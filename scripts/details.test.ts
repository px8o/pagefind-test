import { expect, test } from "bun:test";
import { ruleHistory, setDetails, statementHtml, statementList, variantDetails } from "./details";
import type { ExplorerVariant } from "./explorer-data";
import { loadData } from "./profiles";

const { rules, document } = loadData();
const ids = new Set(rules.map((rule) => rule.id));
const plain = (value: string) => value.replace(/<[^>]+>/g, "");
const sourceText = (value: string) =>
  Bun.escapeHTML(value.replaceAll("**", "").replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1"));

test("each resolved variation retains its complete statement and supporting fields", () => {
  for (const rule of rules) {
    for (const variant of rule.variants) {
      const e = variant.entry;
      expect(plain(statementHtml(variant)), variant.id).toBe(sourceText(e.statement));
      const html = statementList(variant) + variantDetails(variant, document);
      const body = plain(html);
      for (const value of [
        e.danger,
        e.note,
        ...(e.notes ?? []),
        ...(e.corrective_actions ?? []),
        ...(e.following_information ?? []),
        ...(e.following_information_bullets ?? []),
        ...Object.values(e.artifacts ?? {}).flat(),
        ...(e.examples?.flatMap((group) => [group.id, ...group.key_tests, ...group.examples]) ?? []),
        ...(e.terms ?? []),
        ...(e.related ?? []),
        ...(e.notification?.flatMap((n) => [n.name, n.note, n.party]) ?? []),
        ...Object.values(e.rev5_controls_list ?? {}).flat(),
        e.reference,
        e.schema?.name,
      ]) {
        if (value) expect(body, variant.id).toContain(sourceText(value));
      }
      for (const [level, group] of Object.entries(e.pain_timeframes ?? {})) {
        const rating = html.split("<tbody>").find((row) => row.includes(`PAIN-${level}</th>`))!;
        expect(rating, variant.id).toBeDefined();
        for (const item of Object.values(group)) {
          expect(rating).toContain(Bun.escapeHTML(item.description));
          expect(rating).toContain(`<td>${item.timeframe_num} `);
        }
      }
      if (e.schema) expect(html).toContain(`href="${Bun.escapeHTML(e.schema.url)}"`);
      if (e.reference_url) expect(html).toContain(`href="${Bun.escapeHTML(e.reference_url)}"`);
      const controls = [...(e.controls ?? []), ...Object.values(e.rev5_controls_list ?? {}).flat()];
      for (const control of controls) {
        const anchor = control
          .toLowerCase()
          .replace(" (", "-")
          .replace(")", "")
          .replace(".", "-")
          .split("-")
          .map((part) => part.padStart(2, "0"))
          .join("-");
        expect(html, variant.id).toContain(`/#${anchor}"`);
      }
    }
  }
});

test("rule histories, shared and type-specific dates and cross-links survive rendering", () => {
  for (const rule of rules) {
    const history = ruleHistory(rule);
    const details = setDetails(rule);
    expect(plain(details)).toContain(sourceText(rule.info.purpose));
    for (const update of rule.variants[0]!.entry.updated) {
      expect(history).toContain(update.date);
      expect(plain(history)).toContain(sourceText(update.comment));
      if (update.issue) expect(history).toContain(Bun.escapeHTML(update.issue));
    }
    for (const entry of [rule.info.effective, rule.info["20x"]?.effective, rule.info.rev5?.effective]) {
      if (!entry?.date) continue;
      const { obtain, maintain, optional_adoption, grace } = entry.date;
      for (const value of [obtain, maintain, optional_adoption, grace.default]) {
        if (value) expect(details).toContain(value);
      }
      if (grace.until_next_assessment)
        expect(details).toContain(`assessment started after ${grace.default}`);
    }
    const html =
      history +
      details +
      rule.variants.map((v) => statementHtml(v) + variantDetails(v, document)).join("");
    expect(html).not.toMatch(/\n\s*\n|\[object Object\]|\*\*/);
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) expect(ids.has(id!), id).toBe(true);
  }
});

function fixture(entry: Partial<ExplorerVariant["entry"]>): ExplorerVariant {
  return {
    ...rules[0]!.variants[0]!,
    entry: {
      name: "Example",
      statement: "Providers MAY read this.",
      force: "MAY",
      affects: ["Providers"],
      updated: [],
      ...entry,
    },
  };
}

test("secondary obligations, business-day ranges, notifications and notes keep their meaning", () => {
  expect(variantDetails(fixture({}), document)).toBe("");
  const example = fixture({
    statement: "Providers MAY start and MUST NOT stop.",
    timeframe_type: "bizdays",
    timeframe_num_min: 1,
    timeframe_num_max: 3,
    notification: [
      {
        name: "Notify",
        target: "desk@example.org",
        method: "email",
        party: "Provider",
        optional: true,
        note: "Send once.",
      },
    ],
  });
  expect(statementHtml(example)).toBe(
    "Providers <strong>MAY</strong> start and <strong>MUST NOT</strong> stop.",
  );
  const html = variantDetails(example, document);
  expect(html).toContain("1 business day to 3 business days");
  expect(html).toContain("Optional");
  expect(html).toContain('href="mailto:desk@example.org"');
  expect(html).toContain("Send once.");
});

test("source markup is escaped and link targets are restricted", () => {
  const example = fixture({
    statement: "<img src=x onerror=alert(1)> MUST NOT happen.",
    note: "**<script>** [example](javascript:alert(1))",
    schema: { name: "Unsafe", url: "javascript:alert(1)" },
    reference: "X",
    reference_url: 'https://example.org/?q=" onfocus="alert(1)',
    updated: [{ date: "2000-01-01", comment: "<div>test</div>", issue: "data:text/html,test" }],
  });
  const html =
    statementHtml(example) +
    variantDetails(example, document) +
    ruleHistory({ ...rules[0]!, variants: [example] });
  expect(html).not.toMatch(/<(img|script|div)|href="(javascript:|data:)|" onfocus=/);
  expect(html).toContain("&lt;img");
  expect(html).toContain("&lt;script&gt;");
});
