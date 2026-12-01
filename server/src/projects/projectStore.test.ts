import { describe, expect, it } from 'vitest';
import { ProjectStore, parseProjectFile, parseProjectInput } from './projectStore';

const input = (name: string) => parseProjectInput({ name, source: { name: 'Src', technology: 'Oracle' }, target: { name: 'Tgt', technology: 'Postgres' }, allowAiContext: true });
const file = (name: string, category: string, content = 'CREATE TABLE a (id int);') => parseProjectFile({
  name, category, format: 'sql', hash: name, status: 'parsed', note: 'ok', binary: false, content, stats: { tables: 1, columns: 1, primaryKeys: 0, foreignKeys: 0 },
});

describe('ProjectStore', () => {
  it('validates input', () => {
    expect(() => parseProjectInput({ name: '', source: { name: 'a' }, target: { name: 'b' } })).toThrow();
    expect(() => parseProjectInput({ name: 'x', source: { name: '' }, target: { name: 'b' } })).toThrow();
    expect(() => parseProjectFile({ name: 'f.sql', category: 'nonsense', status: 'parsed', content: '' })).toThrow();
  });

  it('keeps source, target and syntax files with their stats, and rejects duplicate names', () => {
    const s = new ProjectStore(null);
    const p = s.create('u1', input('P'));
    s.upsertFile('u1', p.id, file('src.sql', 'source'));
    s.upsertFile('u1', p.id, file('tgt.sql', 'target'));
    s.upsertFile('u1', p.id, file('syntax.md', 'target-syntax', '# Functions'));
    expect(() => s.upsertFile('u1', p.id, file('src.sql', 'source'))).toThrow(/already exists/);
    const sum = s.summary('u1', p.id);
    expect(sum.files.map((f) => f.category).sort()).toEqual(['source', 'target', 'target-syntax']);
    expect(sum.files.find((f) => f.name === 'src.sql')?.stats).toEqual({ tables: 1, columns: 1, primaryKeys: 0, foreignKeys: 0 });
    expect(sum.files.every((f) => !('content' in f))).toBe(true);
    expect(s.bundle('u1', p.id).files[0].content).toContain('CREATE TABLE');
  });

  it('replaces a file by id and bumps the revision', () => {
    const s = new ProjectStore(null);
    const p = s.create('u1', input('P'));
    const meta = s.upsertFile('u1', p.id, file('a.sql', 'source'));
    const before = s.summary('u1', p.id).revision;
    s.upsertFile('u1', p.id, { ...file('a.sql', 'source', 'CREATE TABLE b (x int);'), id: meta.id });
    expect(s.bundle('u1', p.id).files).toHaveLength(1);
    expect(s.summary('u1', p.id).revision).toBeGreaterThan(before);
  });

  it('isolates projects and users', () => {
    const s = new ProjectStore(null);
    const a = s.create('u1', input('A'));
    const b = s.create('u1', input('B'));
    s.upsertFile('u1', a.id, file('only-in-a.sql', 'source'));
    expect(s.summary('u1', b.id).files).toHaveLength(0);
    expect(() => s.summary('u2', a.id)).toThrow(/not found/i);
    expect(s.list('u2')).toEqual([]);
    expect(s.remove('u1', a.id)).toBe(true);
    expect(s.list('u1').map((p) => p.name)).toEqual(['B']);
  });
});
