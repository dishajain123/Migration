// Minimal XML reader and XML data-model extractor. No DOM needed (works in the browser, the gateway and tests).
// Supported schema shapes: <table name=".."><column name=".." type=".." nullable=".." primaryKey=".."/></table>,
// the same with child elements (<name>, <type>), and XSD (xs:element with an inline complexType).

export interface XmlNode { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string; line: number }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === '#') { const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENTITIES[e] ?? m;
  });
}

const local = (n: string) => n.slice(n.indexOf(':') + 1).toLowerCase();

/** Parse XML into a tree. Returns null when the text is not well formed enough to read (unbalanced tags). */
export function parseXml(src: string): XmlNode | null {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '', line: 1 };
  const stack: XmlNode[] = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!(?:DOCTYPE|[A-Z])[^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let line = 1; let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    line += (src.slice(last, m.index).match(/\n/g) ?? []).length; last = m.index;
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) {
      if (stack.length < 2 || stack[stack.length - 1].name !== m[2]) return null;
      stack.pop();
    } else if (m[3] !== undefined) {
      const attrs: Record<string, string> = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? '');
      const node: XmlNode = { name: m[3], attrs, children: [], text: '', line };
      top.children.push(node);
      if (m[5] !== '/') stack.push(node);
    } else if (m[6] !== undefined && stack.length > 1) top.text += decodeEntities(m[6]);
  }
  if (stack.length !== 1) return null;
  return root.children[0] ?? null;
}

const attr = (n: XmlNode, ...names: string[]): string | undefined => {
  const want = names.map((x) => x.toLowerCase());
  for (const k of Object.keys(n.attrs)) if (want.includes(local(k))) return n.attrs[k];
  return undefined;
};
const child = (n: XmlNode, ...names: string[]): XmlNode | undefined => {
  const want = names.map((x) => x.toLowerCase());
  return n.children.find((c) => want.includes(local(c.name)));
};
const field = (n: XmlNode, ...names: string[]): string => (attr(n, ...names) ?? child(n, ...names)?.text ?? '').trim();
const truthy = (v: string) => /^(true|yes|y|1)$/i.test(v.trim());
const falsy = (v: string) => /^(false|no|n|0)$/i.test(v.trim());

export interface XmlColumn { name: string; dataType: string; nullable: boolean | null; primaryKey: boolean; line: number; references?: { table: string; column: string } }
export interface XmlTable { name: string; columns: XmlColumn[]; line: number }

function parseRef(v: string): { table: string; column: string } | undefined {
  const m = /^\s*([^.()\s]+)\s*(?:[.(]\s*([^)\s]+)\s*\)?)?\s*$/.exec(v);
  return m && m[2] ? { table: m[1], column: m[2] } : undefined;
}

function nullableOf(n: XmlNode): boolean | null {
  const nl = field(n, 'nullable', 'isnullable');
  if (nl) return truthy(nl) ? true : falsy(nl) ? false : null;
  const nn = field(n, 'notnull', 'required', 'mandatory');
  if (nn) return truthy(nn) ? false : falsy(nn) ? true : null;
  return null;
}

/** Tables and columns from an XML data model, or null when the document is not a recognised schema shape. */
export function xmlSchema(src: string): { tables: XmlTable[]; warnings: string[] } | null {
  const root = parseXml(src);
  if (!root) return null;
  const tables: XmlTable[] = [];
  const warnings: string[] = [];
  const walk = (n: XmlNode) => {
    const ln = local(n.name);
    if (ln === 'table' || ln === 'entity') {
      const name = field(n, 'name', 'tablename');
      if (!name) { warnings.push(`Line ${n.line}: a <${n.name}> has no name.`); return; }
      const cols: XmlColumn[] = [];
      const collect = (p: XmlNode) => {
        for (const c of p.children) {
          const lc = local(c.name);
          if (lc === 'column' || lc === 'field' || lc === 'attribute' || lc === 'property') {
            const cn = field(c, 'name', 'columnname');
            if (!cn) { warnings.push(`Line ${c.line}: a column has no name.`); continue; }
            const refT = field(c, 'referencestable', 'reftable', 'foreigntable');
            const refC = field(c, 'referencescolumn', 'refcolumn', 'foreigncolumn');
            const refAttr = field(c, 'references', 'ref', 'foreignkey');
            const ref = refT && refC ? { table: refT, column: refC } : refAttr ? parseRef(refAttr) : undefined;
            cols.push({ name: cn, dataType: field(c, 'type', 'datatype', 'sqltype'), nullable: nullableOf(c), primaryKey: truthy(field(c, 'primarykey', 'pk', 'iskey', 'key')), line: c.line, ...(ref ? { references: ref } : {}) });
          } else if (lc === 'columns' || lc === 'fields' || lc === 'attributes') collect(c);
        }
      };
      collect(n);
      for (const pk of n.children.filter((c) => local(c.name) === 'primarykey')) {
        const names = (attr(pk, 'columns', 'column') ?? pk.children.map((x) => x.text.trim()).join(',')).split(',').map((s) => s.trim()).filter(Boolean);
        for (const col of cols) if (names.some((x) => x.toLowerCase() === col.name.toLowerCase())) col.primaryKey = true;
      }
      for (const fk of n.children.filter((c) => local(c.name) === 'foreignkey')) {
        const from = field(fk, 'column', 'columns', 'from'); const rt = field(fk, 'referencestable', 'reftable', 'table', 'totable'); const rc = field(fk, 'referencescolumn', 'refcolumn', 'tocolumn');
        const col = cols.find((c) => c.name.toLowerCase() === from.toLowerCase());
        if (col && rt && rc) col.references = { table: rt, column: rc };
      }
      tables.push({ name, columns: cols, line: n.line });
      return;
    }
    if (ln === 'element' && child(n, 'complexType') && n.attrs.name) {
      const seq = child(child(n, 'complexType') as XmlNode, 'sequence', 'all', 'choice');
      const els = (seq?.children ?? []).filter((c) => local(c.name) === 'element' && c.attrs.name);
      if (els.length) {
        tables.push({
          name: n.attrs.name, line: n.line,
          columns: els.map((c) => ({ name: c.attrs.name, dataType: (c.attrs.type ?? '').replace(/^[^:]*:/, ''), nullable: c.attrs.minOccurs === '0' ? true : c.attrs.minOccurs === undefined || c.attrs.minOccurs === '1' ? false : null, primaryKey: false, line: c.line })),
        });
        return;
      }
    }
    n.children.forEach(walk);
  };
  walk(root);
  return tables.length ? { tables, warnings } : null;
}
