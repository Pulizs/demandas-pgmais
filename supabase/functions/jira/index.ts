// Ponte entre o site de demandas e o Jira.
// Secrets (Supabase → Edge Functions → Secrets):
//   JIRA_BASE_URL     ex.: https://suaempresa.atlassian.net
//   JIRA_EMAIL        e-mail da conta que vai consultar/criar cards
//   JIRA_API_TOKEN    token gerado em https://id.atlassian.com/manage-profile/security/api-tokens
//   JIRA_PROJECT_KEY  chave do projeto onde criar cards (ex.: DONE)
//   JIRA_ISSUE_TYPE   opcional, nome do tipo de item (padrão: "Task")
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGENS = ["https://pulizs.github.io", "http://localhost:5500", "http://127.0.0.1:5500"];
const KEY_RE = /^[A-Z][A-Z0-9_]+-[0-9]+$/;

function cors(req: Request) {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGENS.includes(o) ? o : ORIGENS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const env = (k: string) => (Deno.env.get(k) ?? "").trim();

Deno.serve(async (req) => {
  const h = { ...cors(req), "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const base = env("JIRA_BASE_URL").replace(/\/+$/, "");
  const email = env("JIRA_EMAIL");
  const token = env("JIRA_API_TOKEN");
  const projeto = env("JIRA_PROJECT_KEY");
  const tipo = env("JIRA_ISSUE_TYPE") || "Task";
  const configurado = !!(base && email && token);
  const auth = "Basic " + btoa(`${email}:${token}`);
  const jira = (path: string, init: RequestInit = {}) =>
    fetch(base + path, { ...init, headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json", ...(init.headers ?? {}) } });

  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "JSON inválido" }, 400); }

  if (body.action === "config") {
    return json({ configurado, base_url: base || null, projeto: projeto || null });
  }

  if (!configurado) return json({ configurado: false, error: "Integração com o Jira ainda não configurada" }, 200);

  if (body.action === "status") {
    const keys: string[] = [...new Set((body.keys ?? []).filter((k: unknown) => typeof k === "string" && KEY_RE.test(k)))].slice(0, 60) as string[];
    const issues: Record<string, unknown> = {};
    await Promise.all(keys.map(async (k) => {
      try {
        const r = await jira(`/rest/api/3/issue/${encodeURIComponent(k)}?fields=status,summary,assignee`);
        if (!r.ok) { issues[k] = { erro: r.status === 404 ? "Card não encontrado" : `Erro ${r.status}` }; return; }
        const d = await r.json();
        issues[k] = {
          status: d.fields?.status?.name ?? null,
          categoria: d.fields?.status?.statusCategory?.key ?? null, // new | indeterminate | done
          resumo: d.fields?.summary ?? null,
          responsavel: d.fields?.assignee?.displayName ?? null,
          url: `${base}/browse/${k}`,
        };
      } catch { issues[k] = { erro: "Falha ao consultar o Jira" }; }
    }));
    return json({ configurado: true, base_url: base, issues });
  }

  if (body.action === "criar") {
    if (!projeto) return json({ error: "Defina o secret JIRA_PROJECT_KEY para criar cards" }, 400);
    const id = Number(body.demanda_id);
    if (!Number.isInteger(id)) return json({ error: "demanda_id inválido" }, 400);
    const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
    const { data: d, error } = await sb.from("demandas").select("*").eq("id", id).maybeSingle();
    if (error || !d) return json({ error: "Demanda não encontrada" }, 404);
    if (d.deleted_at) return json({ error: "A demanda está na lixeira" }, 400);
    if (d.jira_key) return json({ error: `A demanda já está ligada a ${d.jira_key}` }, 409);

    const paragrafos = [d.descricao || "Sem descrição.", d.link ? `Link: ${d.link}` : null, `Criado a partir da demanda #${d.id} do site de demandas.`]
      .filter(Boolean).map((t) => ({ type: "paragraph", content: [{ type: "text", text: String(t) }] }));
    const fields: Record<string, unknown> = {
      project: { key: projeto },
      issuetype: { name: tipo },
      summary: String(d.titulo).slice(0, 250),
      description: { type: "doc", version: 1, content: paragrafos },
    };
    if (d.prazo) fields.duedate = d.prazo;
    let r = await jira("/rest/api/3/issue", { method: "POST", body: JSON.stringify({ fields }) });
    if (!r.ok && fields.duedate) { // alguns projetos não têm o campo de prazo na tela
      delete fields.duedate;
      r = await jira("/rest/api/3/issue", { method: "POST", body: JSON.stringify({ fields }) });
    }
    if (!r.ok) {
      const txt = await r.text();
      return json({ error: `O Jira recusou a criação (${r.status})`, detalhe: txt.slice(0, 500) }, 502);
    }
    const criado = await r.json();
    const quem = typeof body.por === "string" ? body.por.slice(0, 60) : null;
    await sb.from("demandas").update({ jira_key: criado.key, atualizado_por: quem }).eq("id", id);
    return json({ key: criado.key, url: `${base}/browse/${criado.key}` });
  }

  return json({ error: "Ação desconhecida" }, 400);
});
