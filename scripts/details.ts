import { normalizeRev5ControlId } from "../rules/tools/src/control-metadata";
import { getDefinitionEntries, visitRequirements } from "../rules/tools/src/traversal";
import type {
  ClassContent,
  EffectiveDates,
  EffectiveEntry,
  PainTimeframes,
  RulesDocument,
} from "../rules/tools/src/types";
import type { ExplorerRule, ExplorerVariant } from "./explorer-data";

const official = "https://www.fedramp.gov/2026/";
const escape = (value: string) => Bun.escapeHTML(value.replace(/[\r\n]+/g, " "));
const paragraph = (label: string, html: string) =>
  html ? `<p><strong>${escape(label)}</strong> ${html}</p>` : "";
const items = (html: string[], tag: "ul" | "ol" = "ul") =>
  html.length ? `<${tag}>${html.map((item) => `<li>${item}</li>`).join("")}</${tag}>` : "";

function link(label: string, href?: string) {
  if (!href || !/^https?:\/\//i.test(href) || !URL.canParse(href)) return escape(label);
  return `<a href="${escape(href)}">${escape(label)}</a>`;
}

// Interpret only the inline conventions actually used by FRR. Escape source text
// before adding tags and never apply text replacements to generated attributes.
function prose(text: string, related: readonly string[] = []) {
  const tokens =
    /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s)]+[\w/]|\b[A-Z]{3}-[A-Z]{3}-[A-Z]{3}\b/g;
  let start = 0;
  let html = "";
  for (const match of text.matchAll(tokens)) {
    const [token, bold, label, url] = match;
    html += escape(text.slice(start, match.index));
    if (bold) html += `<strong>${escape(bold)}</strong>`;
    else if (label) html += link(label, url);
    else if (token.startsWith("http")) html += link(token, token);
    else if (related.includes(token)) html += `<a href="#${token}">${token}</a>`;
    else html += escape(token);
    start = match.index + token.length;
  }
  return html + escape(text.slice(start));
}

export function statementHtml({ entry }: ExplorerVariant): string {
  // The statement can contain secondary obligations with a different force.
  return entry.statement
    .split(/\b(MUST NOT|SHOULD NOT|MUST|SHOULD|MAY)\b/)
    .map((text, index) => (index % 2 ? `<strong>${text}</strong>` : prose(text, entry.related)))
    .join("");
}

// Match the published 2026 heading slugs. The catalog and full control text
// remain on the reference site, so the prototype need only map family routes.
const families: Record<string, string> = {
  AC: "access-control",
  AT: "awareness-and-training",
  AU: "audit-and-accountability",
  CA: "assessment-authorization-and-monitoring",
  CM: "configuration-management",
  CP: "contingency-planning",
  IA: "identification-and-authentication",
  IR: "incident-response",
  MA: "maintenance",
  MP: "media-protection",
  PE: "physical-and-environmental-protection",
  PL: "planning",
  PM: "program-management",
  PS: "personnel-security",
  PT: "personally-identifiable-information-processing-and-transparency",
  RA: "risk-assessment",
  SA: "system-and-services-acquisition",
  SC: "system-and-communications-protection",
  SI: "system-and-information-integrity",
  SR: "supply-chain-risk-management",
};

function control(value: string) {
  const id =
    normalizeRev5ControlId(value) ??
    value
      .toUpperCase()
      .replaceAll(".", "-")
      .replace(/-(\d+)/g, (_, n: string) => "-" + n.padStart(2, "0"));
  const family = families[id.slice(0, 2)];
  if (!family || !/^[A-Z]{2}-\d+(?:-\d+)?$/.test(id)) return escape(value);
  const display = id.replace(/^([A-Z]{2}-\d+)-(\d+)$/, "$1 ($2)");
  return link(display, `${official}reference/controls/${family}/#${id.toLowerCase()}`);
}

function dates(date: EffectiveDates) {
  const grace = date.grace.until_next_assessment
    ? `On the first FedRAMP independent assessment started after ${date.grace.default}`
    : date.grace.default;
  return items([
    ...(date.optional_adoption
      ? [`Optional adoption allowed from ${escape(date.optional_adoption)}`]
      : []),
    `Obtaining initial certification · ${escape(date.obtain)}`,
    `Maintaining ongoing certification · ${escape(date.maintain)}`,
    `Grace period ends · ${escape(grace)}`,
  ]);
}

function timeframe(entry: ClassContent) {
  const units = entry.timeframe_type === "bizdays" ? "business days" : (entry.timeframe_type ?? "");
  const duration = (n: number) => escape(`${n} ${n === 1 ? units.replace(/s$/, "") : units}`.trim());
  if (entry.timeframe_num !== undefined) return duration(entry.timeframe_num);
  const { timeframe_num_min: min, timeframe_num_max: max } = entry;
  if (min !== undefined && max !== undefined) return `${duration(min)} to ${duration(max)}`;
  if (min !== undefined) return `Minimum ${duration(min)}`;
  if (max !== undefined) return `Maximum ${duration(max)}`;
  return "";
}

function painTable(pain: PainTimeframes) {
  const rows = Object.entries(pain).map(([rating, group]) => {
    const entries = Object.values(group);
    const cells = entries.length
      ? entries.map((item) => `<td>${escape(item.description)}</td><td>${timeframe(item)}</td>`)
      : ['<td colspan="2">No timeframe specified</td>'];
    return `<tr><th scope="rowgroup" rowspan="${cells.length}">PAIN-${escape(rating)}</th>${cells.join("</tr><tr>")}</tr>`;
  });
  return (
    "<table><caption>Potential Agency Impact N-rating (PAIN) timeframes</caption>" +
    '<thead><tr><th scope="col">Rating</th><th scope="col">Description</th><th scope="col">Timeframe</th></tr></thead>' +
    rows.map((row) => `<tbody>${row}</tbody>`).join("") +
    "</table>"
  );
}

type Notice = NonNullable<ExplorerVariant["entry"]["notification"]>[number];

function notification(n: Notice, ids: string[]) {
  const method = {
    email: "email",
    form: "form",
    web: "the web",
    update: "an update",
    varies: "the appropriate recipient-specific method",
  }[n.method];
  const target = n.target.trim();
  let action = prose(n.name, ids);
  if (n.url || /^https?:\/\//i.test(target)) action = link(n.name, n.url ?? target);
  else if (n.method === "email" && /^[\w.+-]+@[\w.-]+$/.test(target))
    action = `<a href="mailto:${escape(target)}">${escape(n.name)}</a>`;
  else if (target && target !== n.name) action += ` (${prose(target, ids)})`;
  return (
    (n.optional ? "<strong>Optional</strong> · " : "") +
    `Notify ${escape(n.party)} via ${method} · ${action}` +
    (n.note ? paragraph("Note", prose(n.note, ids)) : "")
  );
}

export function statementList({ entry: e }: ExplorerVariant) {
  const text = (s: string) => prose(s, e.related);
  return (
    (
      items((e.following_information ?? []).map(text), "ol") +
      items((e.following_information_bullets ?? []).map(text))
    ).replace(/<(ol|ul)>/g, '<$1 class="statement-list">') +
    (e.danger ? '<div class="notice">' + paragraph("Warning", text(e.danger)) + "</div>" : "")
  );
}

export function variantDetails({ entry: e }: ExplorerVariant, document: RulesDocument): string {
  const text = (s: string) => prose(s, e.related);
  const parts = [
    paragraph("Timeframe", timeframe(e)),
    e.effective_date && "<p><strong>Effective dates</strong></p>" + dates(e.effective_date),
    e.pain_timeframes && painTable(e.pain_timeframes),
    e.corrective_actions?.length &&
      "<p><strong>Corrective actions</strong></p>" + items(e.corrective_actions.map(text)),
  ];
  const related = new Map<string, string>();
  if (e.related?.length || e.notification?.length)
    visitRequirements(document, ({ id, requirement }) => related.set(id, requirement.name));
  if (e.notification?.length) {
    const ids = [...related.keys()];
    parts.push(
      "<p><strong>Notification</strong></p>" + items(e.notification.map((n) => notification(n, ids))),
    );
  }
  if (e.note) parts.push(paragraph("Note", text(e.note)));
  if (e.notes?.length) parts.push("<p><strong>Notes</strong></p>" + items(e.notes.map(text)));
  for (const [type, values] of Object.entries(e.artifacts ?? {})) {
    const suffix = type === "all" ? "" : ` · ${type === "rev5" ? "Rev5" : escape(type)}`;
    if (values.length)
      parts.push(`<p><strong>Artifacts${suffix}</strong></p>` + items(values.map(text)));
  }
  if (e.schema) parts.push(paragraph("JSON schema", link(e.schema.name, e.schema.url)));
  for (const group of e.examples ?? []) {
    parts.push(
      `<p><strong>${escape(group.id)}</strong></p>`,
      "<p>Key tests</p>" + items(group.key_tests.map(text)),
      "<p>Examples</p>" + items(group.examples.map(text)),
    );
  }
  if (e.rev5_controls_list) {
    parts.push(
      "<p><strong>Rev5 control list</strong></p>" +
        items(
          Object.entries(e.rev5_controls_list).map(
            ([family, list]) => `<strong>${escape(family)}</strong> · ${list.map(control).join(", ")}`,
          ),
        ),
    );
  }
  if (e.controls?.length)
    parts.push(paragraph("Related SP 800-53 controls", e.controls.map(control).join(", ")));
  const reference =
    e.reference_url ??
    (e.reference_url_web_name &&
      `${official}reference/${encodeURIComponent(e.reference_url_web_name)}/`);
  if (e.reference || reference)
    parts.push(paragraph("Reference", link(e.reference ?? reference!, reference)));
  if (e.related?.length) {
    parts.push(
      paragraph(
        "Related rules",
        e.related
          .map((id) =>
            related.has(id)
              ? `<a href="#${encodeURIComponent(id)}">${escape(id)} · ${escape(related.get(id)!)}</a>`
              : escape(id),
          )
          .join(", "),
      ),
    );
  }
  if (e.terms?.length) {
    const definitions = getDefinitionEntries(document).map(({ definition }) => definition);
    parts.push(
      paragraph(
        "Definitions",
        e.terms
          .map((term) => {
            const definition = definitions.find((d) => d.term === term || d.alts.includes(term));
            if (!definition || definition.do_not_link) return escape(term);
            const slug = definition.term
              .toLowerCase()
              .replace(/\s+/g, "-")
              .replace(/[^a-z0-9-]/g, "");
            return link(term, `${official}definitions/#${slug}`);
          })
          .join(", "),
      ),
    );
  }
  return parts.filter(Boolean).join("");
}

export function ruleHistory(rule: ExplorerRule): string {
  const entry = rule.variants[0]!.entry;
  const former =
    "fka" in entry && typeof entry.fka === "string" ? paragraph("Former ID", escape(entry.fka)) : "";
  return (
    former +
    items(
      entry.updated.map(
        (change) =>
          `<strong>${escape(change.date)}</strong> · ${prose(change.comment)}` +
          (change.issue ? ` (${link("Source issue", change.issue)})` : ""),
      ),
    )
  );
}

function effective(label: string, value: EffectiveEntry) {
  return (
    paragraph(
      label,
      escape(value.is === "no" ? "Not applicable" : value.is) +
        (value.current_status ? ` · ${escape(value.current_status)}` : ""),
    ) +
    (value.date ? dates(value.date) : "") +
    (value.comments ?? []).map((comment) => `<p>${prose(comment)}</p>`).join("") +
    (value.warnings ?? []).map((warning) => paragraph("Warning", prose(warning))).join("") +
    (value.signup_url ? `<p>${link("Sign-up form", value.signup_url)}</p>` : "")
  );
}

// The source leaves flow objects untyped. Render recognized steps as a readable
// alternative to the reference site's Mermaid diagrams, with direct rule links.
function workflows(flows: unknown[] = []) {
  const endpoint = (text: string) =>
    /^[A-Z]{3}-[A-Z]{3}-[A-Z]{3}$/.test(text) ? `<a href="#${text}">${text}</a>` : escape(text);
  return flows
    .map((flow) => {
      if (!flow || typeof flow !== "object" || !("steps" in flow) || !Array.isArray(flow.steps))
        return "";
      const steps = flow.steps.flatMap((step) => {
        if (typeof step?.from !== "string" || typeof step?.to !== "string") return [];
        const note = typeof step.description === "string" ? ` · ${prose(step.description)}` : "";
        return [`${endpoint(step.from)} → ${endpoint(step.to)}${note}`];
      });
      const activity =
        "activity" in flow && typeof flow.activity === "string" ? escape(flow.activity) : "";
      const description =
        "description" in flow && typeof flow.description === "string" ? prose(flow.description) : "";
      return (
        paragraph("Workflow", activity) + (description ? `<p>${description}</p>` : "") + items(steps)
      );
    })
    .join("");
}

export function setDetails({ info }: ExplorerRule): string {
  const parts = [
    `<p>${prose(info.purpose)}</p>`,
    paragraph("Ruleset status", escape(info.status) + (info.tag ? ` · ${escape(info.tag)}` : "")),
  ];
  if (info.effective) parts.push(effective("Adoption", info.effective));
  parts.push(workflows(info.flows));
  for (const type of ["20x", "rev5"] as const) {
    const entry = info[type]?.effective;
    const body = (entry ? effective(type === "rev5" ? "Rev5" : type, entry) : "") + workflows(info[type]?.flows);
    if (body) parts.push(`<div data-framework="${type}">${body}</div>`);
  }
  parts.push(
    `<p>${link(`Official ${info.name} reference`, `${official}reference/${encodeURIComponent(info.web_name)}/`)}</p>`,
  );
  return parts.join("");
}
