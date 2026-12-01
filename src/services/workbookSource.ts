import { config } from '@/config';
import { buildProjectModel } from '@/domain/ingest/model';
import { parseWorkbookCsv } from '@/domain/parse';
import type { WorkbookModel } from '@/types';
import { loadActiveProject, onProjectDataInvalidated } from './projectData';

let cache: Promise<WorkbookModel> | null = null;
onProjectDataInvalidated(() => { cache = null; });

async function loadSampleWorkbook(): Promise<WorkbookModel> {
  const res = await fetch(config.workbookCsvUrl);
  if (!res.ok) {
    throw new Error(`Workbook CSV not found at ${config.workbookCsvUrl} (HTTP ${res.status}). Copy CrisMac_to_TRAQ_Combined.csv into public/data/.`);
  }
  const text = await res.text();
  if (!text.replace(/^﻿/, '').trimStart().startsWith('Sheet_Name')) {
    throw new Error('The file at /data/CrisMac_to_TRAQ_Combined.csv is missing or is not the combined workbook CSV (header must start with Sheet_Name).');
  }
  return parseWorkbookCsv(text);
}

async function load(): Promise<WorkbookModel> {
  const ctx = await loadActiveProject();
  return ctx.project.profileId === 'crismac-traq' ? loadSampleWorkbook() : buildProjectModel(ctx.project, ctx.files);
}

/**
 * Cached normalized metadata model of the ACTIVE project: the sample workbook for the CrisMAC -> TRAQ profile, or the
 * model built from the project's uploaded files. Every agent service reads this, never a file or workbook directly.
 */
export function getWorkbook(): Promise<WorkbookModel> {
  if (!cache) {
    cache = load().catch((e) => {
      cache = null;
      throw e;
    });
  }
  return cache;
}
