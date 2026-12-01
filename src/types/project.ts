// Migration project models. Shared by the browser and the gateway (server/src/projects). Mirror in Pydantic later.

export const FILE_CATEGORIES = [
  'source', 'target', 'target-syntax', 'mapping', 'business-rules', 'documentation', 'sample-data', 'output-template', 'context',
] as const;
export type FileCategory = typeof FILE_CATEGORIES[number];

export const FILE_CATEGORY_LABEL: Record<FileCategory, string> = {
  source: 'Source model', target: 'Target model', 'target-syntax': 'Target syntax / reference', mapping: 'Source-to-target mapping', 'business-rules': 'Business rules / SQL',
  documentation: 'Documentation', 'sample-data': 'Sample data', 'output-template': 'Output template', context: 'Supporting context',
};

/** What was read from a data-model file: used for validation, preview headers and the "is this model usable" check. */
export interface SchemaStats { tables: number; columns: number; primaryKeys: number; foreignKeys: number }

export type FileFormat = 'csv' | 'tsv' | 'sql' | 'json' | 'xml' | 'yaml' | 'text' | 'markdown' | 'xlsx' | 'pdf' | 'unknown';

/**
 * parsed = read into the normalized model; needs-config = structure could not be inferred, the user must pick columns;
 * stored-only = kept (and used as AI context where text) but not turned into metadata; error = could not be read.
 */
export type FileStatus = 'parsed' | 'needs-config' | 'stored-only' | 'error';

/** What a CSV/TSV table is, and which header holds which field. Inferred when possible, edited by the user otherwise. */
export type TabularPurpose = 'schema' | 'mapping' | 'rules';
export interface TabularConfig {
  purpose: TabularPurpose;
  /** Row index (0-based) holding the header. */
  headerRow: number;
  /** Field -> header text. Fields depend on the purpose, see `domain/ingest/tabular.ts`. */
  columns: Record<string, string>;
}

export interface ProjectFileMeta {
  id: string;
  name: string;
  size: number;
  category: FileCategory;
  format: FileFormat;
  /** Content hash (see `domain/ingest/hash.ts`), used for duplicate detection. */
  hash: string;
  uploadedAt: string;
  status: FileStatus;
  /** Plain-language outcome of parsing: what was found, or why not. */
  note: string;
  /** True when `content` is base64 (binary formats), false for decoded text. */
  binary: boolean;
  config?: TabularConfig;
  /** Set when the file defines tables (DDL, schema CSV/sheet, JSON or XML schema). */
  stats?: SchemaStats;
}
export interface ProjectFile extends ProjectFileMeta { content: string }

export interface SystemSpec {
  name: string;
  /** Free text such as "Oracle 19c", "SQL Server", "Salesforce", "REST API". */
  technology: string;
}

/** `crismac-traq` is the bundled sample; `generic` has no built-in knowledge of either system. */
export type ProfileId = 'generic' | 'crismac-traq';

export interface MigrationProject {
  id: string;
  name: string;
  description: string;
  profileId: ProfileId;
  source: SystemSpec;
  target: SystemSpec;
  objectives: string;
  /** Free-form rule-engine / syntax notes the user wants the conversion and AI to respect. */
  targetSyntaxNotes: string;
  /** Explicit consent to send project content (names, SQL, documents) to the configured AI provider. */
  allowAiContext: boolean;
  createdAt: string;
  updatedAt: string;
  /** Bumped on every file or configuration change; derived results (model, knowledge) are keyed by it. */
  revision: number;
}

export interface ProjectSummary extends MigrationProject {
  files: ProjectFileMeta[];
  builtIn: boolean;
}

export interface ProjectInput {
  name: string;
  description?: string;
  profileId?: ProfileId;
  source: SystemSpec;
  target: SystemSpec;
  objectives?: string;
  targetSyntaxNotes?: string;
  allowAiContext?: boolean;
}

export const SAMPLE_PROJECT_ID = 'sample-crismac-traq';
