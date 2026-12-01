import type { ColumnResolution, ProcSource, ReviewedMapping, WorkbookModel } from '@/types';
import type { ProjectFile } from '@/types/project';
import type { ExportDoc } from './exporters/types';
import { spec, type PromptSpec } from './aiPrompts';
import { extractJson } from './jsonExtract';
import { buildMappingIndex, resolveColumn } from './ruleConversion/resolve';
import { parseSqlExpr, walkExpr } from './ruleConversion/sqlExpr';

/*
 * Generic rule conversion (Agent 5) for any source/target pair. Source logic comes verbatim from uploaded SQL or rule
 * lists; columns are resolved through approved mappings (Agent 4); the model proposes a target expression in the syntax the
 * project describes; every proposal is validated against the target data model. Nothing is executed and nothing is assumed
 * about the target language beyond what the project's syntax notes and documents say. A system-specific engine (such as
 * the CrisMAC -> TRAQ converter) is a profile that plugs in beside this, not a dependency of it.
 */

export interface SourceRule {
  id: string;
  label: string;
  kind: 'sql' | 'rule-list';
  table: string;
  column: string;
  /** Source logic, verbatim, one entry per statement/row with its file and line. */
  logic: string;
  provenance: string;
  refs: { table: string; column: string }[];
  params: string[];
  /** Constructs the parser could not represent. Shown to the reviewer; never silently dropped. */
  unsupported: string[];
}

export interface ResolvedRule { rule: SourceRule; target: ColumnResolution; refs: ColumnResolution[] }

export interface RuleOutput {
  expression: string;
  explanation: string;
  origin: 'ai' | 'manual';
  confidence?: number;
  provider?: string;
  model?: string;
  decision?: 'approved' | 'rejected';
  editedAt: string;
}

export interface RuleIssue { severity: 'error' | 'warning' | 'info'; code: string; message: string }

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}...` : s);
const up = (s: string) => s.toUpperCase();

/** Rules from uploaded procedures (one per written column) and from uploaded rule lists. */
export function collectSourceRules(model: WorkbookModel, procs: ProcSource[]): SourceRule[] {
  const out: SourceRule[] = [];
  for (const p of procs) {
    const byCol = new Map<string, SourceRule>();
    for (const s of p.steps) {
      if (s.housekeeping || s.tableKind === 'local-temp' || s.type === 'EXEC' || !s.table) continue;
      for (const c of s.columns) {
        const id = `${p.name}::${s.table}.${c.name}`;
        const rule = byCol.get(id) ?? { id, label: `${p.name}: ${s.table}.${c.name}`, kind: 'sql' as const, table: s.table, column: c.name, logic: '', provenance: `${p.file}:${s.lineStart}`, refs: [], params: [], unsupported: [] };
        const text = c.expressionFull ?? c.expression;
        rule.logic += `${rule.logic ? '\n' : ''}[${p.file}:${s.lineStart}] ${s.type} ${s.table}.${c.name} = ${text}${s.guard ? `\n    WHEN ${s.guard}` : ''}${s.where ? `\n    WHERE ${s.where}` : ''}`;
        try {
          walkExpr(parseSqlExpr(text), (n) => {
            if (n.k === 'col') {
              const column = n.parts[n.parts.length - 1];
              const owner = n.parts.length >= 2 ? n.parts[n.parts.length - 2] : (s.reads[0] ?? '');
              const table = s.aliases?.[owner] ?? owner;
              if (column && !rule.refs.some((r) => r.table === table && r.column === column)) rule.refs.push({ table, column });
            } else if (n.k === 'var' && !rule.params.includes(n.name)) rule.params.push(n.name);
            else if (n.k === 'unsupported') rule.unsupported.push(`${n.reason}: ${clip(n.text, 80)}`);
          });
        } catch { rule.unsupported.push(`Expression could not be parsed: ${clip(text, 80)}`); }
        byCol.set(id, rule);
      }
    }
    out.push(...byCol.values());
  }
  const sourceCols = new Map<string, string>(); // upper column -> table, first owner wins
  for (const t of model.tables) if (t.system === 'CrisMac') for (const c of t.columns) if (!sourceCols.has(up(c.name))) sourceCols.set(up(c.name), t.name);
  for (const r of model.rules ?? []) {
    const refs: SourceRule['refs'] = [];
    for (const m of r.expression.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
      const table = sourceCols.get(up(m[0]));
      if (table && !refs.some((x) => x.column === m[0])) refs.push({ table, column: m[0] });
    }
    out.push({ id: r.id, label: r.name || `${r.table}.${r.column}`.replace(/^\.|\.$/g, '') || `Rule row ${r.rowNo}`, kind: 'rule-list', table: r.table, column: r.column, logic: `[${r.sheet}:${r.rowNo}] ${r.expression}${r.description ? `\n    (${r.description})` : ''}`, provenance: `${r.sheet}:${r.rowNo}`, refs, params: Array.from(new Set(r.expression.match(/@\w+/g) ?? [])), unsupported: [] });
  }
  return out;
}

/** Resolve each rule's written column and referenced columns through Agent 4 mappings (manual > approved > documented > name match > suggestion). */
export function resolveRules(model: WorkbookModel, rules: SourceRule[], reviewed: ReviewedMapping[]): ResolvedRule[] {
  const index = buildMappingIndex(model, reviewed);
  const targetCol = (table: string, column: string) => model.tables.find((t) => t.system === 'TRAQ' && up(t.name) === up(table))?.columns.find((c) => up(c.name) === up(column));
  return rules.map((rule) => {
    const direct = rule.kind === 'rule-list' ? targetCol(rule.table, rule.column) : undefined;
    const target: ColumnResolution = direct
      ? { crismacTable: up(rule.table), crismacColumn: up(rule.column), status: 'documented', chosen: { table: direct.table, column: direct.name, dataType: direct.dataType, basis: 'workbook' }, candidates: [], note: 'The rule list names a column of the target data model.' }
      : resolveColumn(model, index, rule.table, rule.column);
    const preferTable = target.chosen?.table;
    return { rule, target, refs: rule.refs.map((r) => resolveColumn(model, index, r.table, r.column, preferTable)) };
  });
}

const CONFIRMED = new Set(['approved', 'documented']);
const mappingProblem = (r: ColumnResolution, role: string): RuleIssue | null => {
  const name = `${r.crismacTable}.${r.crismacColumn}`;
  if (CONFIRMED.has(r.status)) return null;
  const why = r.status === 'missing' ? 'has no mapping' : r.status === 'ambiguous' ? 'has several possible target columns' : r.status === 'suggested' ? 'only has a Simulated suggestion, not a mapping' : 'is matched by name only';
  return { severity: 'error', code: role === 'target' ? 'TARGET_UNMAPPED' : 'REF_UNMAPPED', message: `${role === 'target' ? 'Written column' : 'Referenced column'} ${name} ${why}. Confirm it in Mapping.` };
};

/** Uploaded target-syntax files that can be read as text (PDFs and other binaries are kept but cannot be used). */
export const syntaxFilesOf = (files: ProjectFile[]): ProjectFile[] => files.filter((f) => f.category === 'target-syntax' && !f.binary && f.status !== 'error');

/**
 * Allowed function names, when the project lists them: a "Functions: A, B, C" line in the target syntax notes or in an uploaded
 * syntax file, or a JSON syntax file with a `functions` array (strings or `{ name }`). Null = no specification given, so
 * functions are reported as unverified rather than assumed valid or invalid.
 */
export function allowedFunctions(syntaxNotes: string, syntaxFiles: ProjectFile[] = []): Set<string> | null {
  const names = new Set<string>();
  const addList = (s: string) => s.split(/[\s,;]+/).map((x) => x.replace(/\(\)$/, '').trim()).filter(Boolean).forEach((x) => names.add(up(x)));
  const scan = (text: string) => { for (const m of text.matchAll(/^\s*(?:allowed\s+)?functions?\s*[:=]\s*(.+)$/gim)) addList(m[1]); };
  scan(syntaxNotes);
  for (const f of syntaxFilesOf(syntaxFiles)) {
    scan(f.content);
    if (f.format === 'json') {
      try {
        const v: unknown = JSON.parse(f.content);
        const list = v && typeof v === 'object' ? (v as { functions?: unknown }).functions : undefined;
        if (Array.isArray(list)) for (const x of list) { if (typeof x === 'string') names.add(up(x.replace(/\(\)$/, ''))); else if (x && typeof x === 'object' && typeof (x as { name?: unknown }).name === 'string') names.add(up((x as { name: string }).name)); }
      } catch { /* not JSON: the Functions: line scan above already ran */ }
    }
  }
  return names.size ? names : null;
}

/** The target syntax the conversion may rely on: manual notes plus the names of uploaded syntax files. Empty = none provided. */
export function hasTargetSyntax(syntaxNotes: string, files: ProjectFile[]): boolean {
  return !!syntaxNotes.trim() || syntaxFilesOf(files).length > 0;
}

const STRUCTURE = new Set(['IF', 'CASE', 'WHEN', 'THEN', 'ELSE', 'AND', 'OR', 'NOT', 'IN']);

/** Problems with a proposed or edited expression. Errors block approval and export. */
export function outputIssues(res: ResolvedRule, expression: string, model: WorkbookModel, functions: Set<string> | null): RuleIssue[] {
  const issues: RuleIssue[] = [];
  const e = expression.trim();
  if (!e) return [{ severity: 'error', code: 'EMPTY', message: 'The target expression is empty.' }];
  if (/\[\[|\]\]/.test(e)) issues.push({ severity: 'error', code: 'PLACEHOLDER', message: 'Contains [[...]] placeholders: unresolved items remain.' });
  const noStr = e.replace(/'[^']*'/g, "''");
  let depth = 0;
  for (const ch of noStr) { if (ch === '(' || ch === '[') depth++; else if (ch === ')' || ch === ']') depth--; if (depth < 0) break; }
  if (depth !== 0) issues.push({ severity: 'error', code: 'BRACKETS', message: 'Unbalanced brackets.' });
  if ((noStr.match(/"/g) ?? []).length % 2 !== 0) issues.push({ severity: 'error', code: 'QUOTES', message: 'Unbalanced double quotes.' });
  for (const p of res.rule.params) if (e.includes(p)) issues.push({ severity: 'error', code: 'PARAM_UNRESOLVED', message: `The source parameter ${p} is still in the expression. Replace it with a target value or expression.` });

  const targets = model.tables.filter((t) => t.system === 'TRAQ');
  const sources = model.tables.filter((t) => t.system === 'CrisMac');
  const seen = new Set<string>();
  for (const m of e.matchAll(/(?:"([^"]+)"|\[([^\]]+)\]|\b([A-Za-z_][\w$]*))\s*\.\s*(?:"([^"]+)"|\[([^\]]+)\]|([A-Za-z_][\w$]*))/g)) {
    const tbl = m[1] ?? m[2] ?? m[3]; const col = m[4] ?? m[5] ?? m[6];
    const key = `${up(tbl)}.${up(col)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const tt = targets.find((t) => up(t.name) === up(tbl));
    if (tt) { if (!tt.columns.some((c) => up(c.name) === up(col))) issues.push({ severity: 'error', code: 'UNKNOWN_TARGET_COLUMN', message: `${tbl}.${col} is not a column of the target data model.` }); continue; }
    if (sources.some((t) => up(t.name) === up(tbl))) issues.push({ severity: 'error', code: 'SOURCE_REFERENCE', message: `${tbl}.${col} is a source column; the expression must use target columns.` });
  }
  for (const r of res.refs) {
    if (r.chosen) continue;
    if (new RegExp(`\\b${r.crismacColumn.replace(/[$]/g, '\\$')}\\b`, 'i').test(noStr)) issues.push({ severity: 'error', code: 'SOURCE_COLUMN_LEFT', message: `Source column ${r.crismacTable}.${r.crismacColumn} has no mapping but appears in the expression.` });
  }
  const names = new Set(Array.from(noStr.replace(/"[^"]*"/g, '').matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g), (m) => up(m[1])).filter((n) => !STRUCTURE.has(n)));
  if (functions) {
    for (const n of names) if (!functions.has(n)) issues.push({ severity: 'error', code: 'FUNCTION_NOT_ALLOWED', message: `${n}( is not in the target function list given in the project's syntax notes.` });
  } else if (names.size) {
    issues.push({ severity: 'warning', code: 'FUNCTIONS_UNVERIFIED', message: `Functions used (${Array.from(names).join(', ')}) were not checked: no function list ("Functions: ...") is given in the project's syntax notes.` });
  }
  return issues;
}

/** All issues for a rule: mapping problems, parser notes, and (when an expression exists) expression problems. */
export function ruleIssues(res: ResolvedRule, output: RuleOutput | undefined, model: WorkbookModel, functions: Set<string> | null): RuleIssue[] {
  const issues: RuleIssue[] = [];
  const t = mappingProblem(res.target, 'target'); if (t) issues.push(t);
  for (const r of res.refs) { const i = mappingProblem(r, 'ref'); if (i) issues.push(i); }
  for (const u of res.rule.unsupported) issues.push({ severity: 'warning', code: 'UNSUPPORTED_SQL', message: `Unsupported or ambiguous construct in the source: ${u}` });
  issues.push(...(output ? outputIssues(res, output.expression, model, functions) : [{ severity: 'error' as const, code: 'NO_OUTPUT', message: 'No target expression yet. Convert with AI or write one.' }]));
  return issues;
}

export const hasErrors = (issues: RuleIssue[]) => issues.some((i) => i.severity === 'error');

// ---- AI proposal: model proposes, validator checks ----

export const MAX_CONVERSION_RULES = 8;
export interface ConversionProposal { ruleId: string; expression: string; explanation: string; confidence: number }
export interface ConversionSet { proposals: ConversionProposal[]; rejected: { ruleId: string; reason: string }[]; unresolved: { ruleId: string; reason: string }[]; askedIds: string[] }
export interface ConversionInput { prompt: PromptSpec; rules: ResolvedRule[]; model: WorkbookModel; functions: Set<string> | null }

const SCHEMA = [
  'JSON schema: {"rules": [{"id": string (copied exactly), "expression": string, "explanation": string (one or two sentences), "confidence": integer 0-100}],',
  '"unresolved": [{"id": string, "reason": string}]}.',
  'Write each expression in the TARGET SYNTAX described in the context. Use only target columns from TARGET COLUMNS and only functions, operators and constructs the syntax notes or specification excerpts name.',
  'If the context says no target syntax was provided, use only column references, literals and the plain operators of the named target technology; use no function you cannot justify from the context.',
  'If the logic needs a source column with no mapped target column, a parameter with no value, an operation the target syntax does not cover (name the operation), or a construct you are unsure the target supports, do NOT guess:',
  'put the rule in "unresolved" and say what is missing. An unresolved rule is better than a wrong expression.',
].join(' ');

function ruleBlock(r: ResolvedRule, logicMax: number): string {
  const mapped = [r.target, ...r.refs].filter((x) => x.chosen).map((x) => `${x.crismacTable}.${x.crismacColumn} -> ${x.chosen?.table}.${x.chosen?.column}`);
  const missing = [r.target, ...r.refs].filter((x) => !x.chosen).map((x) => `${x.crismacTable}.${x.crismacColumn}`);
  return [
    `- rule=${r.rule.id}`,
    `  writes: ${r.target.chosen ? `${r.target.chosen.table}.${r.target.chosen.column}` : `${r.rule.table}.${r.rule.column} (no target column)`}`,
    `  source logic:\n${clip(r.rule.logic, logicMax).split('\n').map((l) => `    ${l}`).join('\n')}`,
    `  mapped columns: ${clip(mapped.join('; '), 600) || 'none'}`,
    `  source columns with no target: ${clip(missing.join('; '), 400) || 'none'}`,
    ...(r.rule.params.length ? [`  parameters: ${r.rule.params.join(', ')}`] : []),
  ].join('\n');
}

/**
 * Prompt for as many rules as fit the budget. Context is limited to: the rules, their mapped target columns, the project's
 * syntax notes and the few document excerpts retrieved for these rules - never the whole model or whole files.
 */
export function buildConversionInput(
  model: WorkbookModel, rules: ResolvedRule[],
  ctx: { syntaxNotes: string; excerpts: string[]; targetName: string; sourceName: string; targetTech?: string; sourceTech?: string; hasSyntax: boolean; functions: Set<string> | null },
  budget = 12000,
): ConversionInput | null {
  const picked: ResolvedRule[] = [];
  const blocks: string[] = [];
  let used = 0;
  for (const r of rules.slice(0, MAX_CONVERSION_RULES)) {
    const blk = ruleBlock(r, 1600);
    if (picked.length > 0 && used + blk.length > budget * 0.5) break;
    picked.push(r); blocks.push(blk); used += blk.length + 1;
  }
  if (!picked.length) return null;
  const tables = Array.from(new Set(picked.flatMap((r) => [r.target, ...r.refs]).flatMap((x) => (x.chosen ? [x.chosen.table] : []))));
  const listing = tables.flatMap((tn) => {
    const t = model.tables.find((x) => x.name === tn);
    return t ? [`${t.name}(${clip(t.columns.map((c) => `${c.name}${c.dataType ? ` ${c.dataType}` : ''}`).join(', '), 1400)})`] : [];
  }).join('\n');
  const context = [
    `SOURCE SYSTEM: ${ctx.sourceName}${ctx.sourceTech ? ` (${ctx.sourceTech})` : ''}. TARGET SYSTEM: ${ctx.targetName}${ctx.targetTech ? ` (${ctx.targetTech})` : ''}.`,
    ctx.hasSyntax
      ? `TARGET SYNTAX NOTES (from the project):\n${clip(ctx.syntaxNotes.trim() || 'None entered; see the specification excerpts.', 1800)}`
      : 'TARGET SYNTAX: NO TARGET SYNTAX WAS PROVIDED for this project.',
    ...(ctx.functions ? [`ALLOWED FUNCTIONS (the only functions you may call): ${Array.from(ctx.functions).slice(0, 80).join(', ')}`] : []),
    ...(ctx.excerpts.length ? [`TARGET SPECIFICATION EXCERPTS (uploaded documents):\n${ctx.excerpts.map((e, i) => `[${i + 1}] ${clip(e, 900)}`).join('\n')}`] : []),
    `RULES TO CONVERT (${picked.length}${rules.length > picked.length ? ` of ${rules.length}` : ''}):\n${blocks.join('\n')}`,
    `TARGET COLUMNS (the only columns you may reference):\n${listing || 'none'}`,
  ].join('\n\n');
  const prompt = spec(`Convert each ${ctx.sourceName} rule to a ${ctx.targetName} expression in the target syntax, preserving its meaning, or report it as unresolved. Every expression is validated and stays a draft until a person approves it.`, SCHEMA, context, 3072);
  return { prompt, rules: picked, model, functions: ctx.functions };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Validate the model's answer. Returns null only when it is not the expected JSON at all. */
export function parseConversionOutput(input: ConversionInput, text: string): ConversionSet | null {
  const o = extractJson(text);
  if (!isObj(o) || !Array.isArray(o.rules)) return null;
  const byId = new Map(input.rules.map((r) => [r.rule.id, r]));
  const set: ConversionSet = { proposals: [], rejected: [], unresolved: [], askedIds: input.rules.map((r) => r.rule.id) };
  const answered = new Set<string>();
  for (const p of o.rules.filter(isObj)) {
    const id = typeof p.id === 'string' ? p.id.trim() : '';
    const expression = typeof p.expression === 'string' ? p.expression.trim() : '';
    const res = byId.get(id);
    if (!res) { set.rejected.push({ ruleId: id || '(none)', reason: 'Names a rule that was not asked about.' }); continue; }
    if (answered.has(id)) { set.rejected.push({ ruleId: id, reason: 'A second answer for the same rule; the first is kept.' }); continue; }
    const problem = outputIssues(res, expression, input.model, input.functions).find((i) => i.severity === 'error');
    if (problem) { set.rejected.push({ ruleId: id, reason: problem.message }); continue; }
    answered.add(id);
    set.proposals.push({
      ruleId: id, expression,
      explanation: typeof p.explanation === 'string' && p.explanation.trim() ? p.explanation.trim() : 'No explanation given.',
      confidence: typeof p.confidence === 'number' && Number.isFinite(p.confidence) ? Math.max(1, Math.min(99, Math.round(p.confidence))) : 50,
    });
  }
  const said = new Map<string, string>();
  for (const u of Array.isArray(o.unresolved) ? o.unresolved.filter(isObj) : []) if (typeof u.id === 'string') said.set(u.id.trim(), typeof u.reason === 'string' ? u.reason.trim() : '');
  for (const r of input.rules) if (!answered.has(r.rule.id)) set.unresolved.push({ ruleId: r.rule.id, reason: said.get(r.rule.id) || 'The model gave no usable answer for this rule.' });
  return set;
}

// ---- Export ----

const COLUMN_FIELDS: { re: RegExp; value: (r: ResolvedRule, o: RuleOutput) => string }[] = [
  { re: /^(rule\s*(id|name)?|id)$/i, value: (r) => r.rule.id },
  { re: /(source|legacy).*(table|entity)|^source$/i, value: (r) => r.rule.table },
  { re: /(source|legacy).*(column|field)/i, value: (r) => r.rule.column },
  { re: /(target|dest).*(table|entity)|^(table|entity)$/i, value: (r) => r.target.chosen?.table ?? '' },
  { re: /(target|dest).*(column|field)|^(column|field)$/i, value: (r) => r.target.chosen?.column ?? '' },
  { re: /expression|logic|formula|rule\s*text|derivation/i, value: (_r, o) => o.expression },
  { re: /explanation|description|comment|remark|note/i, value: (_r, o) => o.explanation },
  { re: /status/i, value: () => 'Approved' },
  { re: /origin|source\s*file|provenance|lineage/i, value: (r) => r.rule.provenance },
];
export const DEFAULT_EXPORT_COLUMNS = ['Rule ID', 'Source table', 'Source column', 'Target table', 'Target column', 'Target expression', 'Explanation', 'Origin', 'Status'];

/** Header row of an uploaded output template (first non-empty row), so exports follow the user's layout. */
export function templateColumns(csvRows: string[][]): string[] { return (csvRows.find((r) => r.some((c) => c.trim())) ?? []).map((c) => c.trim()); }

/** Columns the exporter cannot fill from known data. They are left empty and reported, never invented. */
export function unfilledTemplateColumns(columns: string[]): string[] {
  const filled = columns.map((c) => COLUMN_FIELDS.some((f) => f.re.test(c)));
  return columns.filter((_, i) => !filled[i]);
}

export interface ExportInput { resolved: ResolvedRule[]; outputs: Record<string, RuleOutput>; issuesOf: (r: ResolvedRule) => RuleIssue[]; columns?: string[]; sourceName: string; targetName: string; generatedAt: string }

/** Validated export: approved rules with no error. Whatever is left out is reported in the "Excluded" sheet. */
export function validatedExport(i: ExportInput): { doc: ExportDoc; included: number; excluded: number } {
  const columns = i.columns?.length ? i.columns : DEFAULT_EXPORT_COLUMNS;
  const rows: (string | number)[][] = [];
  const excluded: (string | number)[][] = [];
  for (const r of i.resolved) {
    const out = i.outputs[r.rule.id];
    const issues = i.issuesOf(r);
    if (out?.decision === 'approved' && !hasErrors(issues)) {
      rows.push(columns.map((c) => COLUMN_FIELDS.find((f) => f.re.test(c))?.value(r, out) ?? ''));
    } else {
      excluded.push([r.rule.id, out?.decision ?? 'pending', issues.filter((x) => x.severity === 'error').map((x) => x.message).join(' | ') || (out ? 'Not approved yet.' : 'No expression.')]);
    }
  }
  const doc: ExportDoc = {
    title: `${i.sourceName} → ${i.targetName}: converted rules`, subtitle: `${rows.length} approved rule(s); ${excluded.length} excluded`, generatedAt: i.generatedAt,
    source: 'Source logic from uploaded files; expressions approved by a reviewer; validated against the target data model.',
    sheets: [{ name: 'Rules', columns, rows }, { name: 'Excluded', columns: ['Rule ID', 'Decision', 'Why not exported'], rows: excluded }],
  };
  return { doc, included: rows.length, excluded: excluded.length };
}

/** Review report: every rule with its source logic, expression, origin and open issues. Always available; marked as not validated. */
export function reviewReport(i: ExportInput): ExportDoc {
  return {
    title: `${i.sourceName} → ${i.targetName}: conversion review report`, subtitle: 'Not a validated export: includes drafts, rejected and blocked rules.', generatedAt: i.generatedAt,
    source: 'Source logic from uploaded files; AI drafts are labelled; issues come from deterministic checks.',
    sheets: [{
      name: 'Review', columns: ['Rule ID', 'Provenance', 'Source logic', 'Target column', 'Expression', 'Origin', 'Decision', 'Errors', 'Warnings'],
      rows: i.resolved.map((r) => {
        const o = i.outputs[r.rule.id]; const is = i.issuesOf(r);
        return [r.rule.id, r.rule.provenance, r.rule.logic, r.target.chosen ? `${r.target.chosen.table}.${r.target.chosen.column}` : '', o?.expression ?? '', o ? (o.origin === 'ai' ? `AI · ${o.provider ?? ''} · ${o.model ?? ''}` : 'Manual') : '', o?.decision ?? 'pending', is.filter((x) => x.severity === 'error').map((x) => x.message).join(' | '), is.filter((x) => x.severity === 'warning').map((x) => x.message).join(' | ')];
      }),
    }],
  };
}
