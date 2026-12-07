export interface DailyNotesConfig {
  format: string;
  folder: string;
  template: string;
}

export const DEFAULT_DAILY_CONFIG: DailyNotesConfig = {
  format: 'YYYY-MM-DD',
  folder: '',
  template: '',
};

export function parseDailyNotesConfig(raw: string | null): DailyNotesConfig {
  if (!raw) {
    return DEFAULT_DAILY_CONFIG;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return DEFAULT_DAILY_CONFIG;
    }
    const record = parsed as {
      format?: unknown;
      folder?: unknown;
      template?: unknown;
    };
    return {
      format:
        typeof record.format === 'string' && record.format.trim()
          ? record.format
          : DEFAULT_DAILY_CONFIG.format,
      folder:
        typeof record.folder === 'string'
          ? record.folder.replace(/^\/+|\/+$/g, '')
          : '',
      template:
        typeof record.template === 'string'
          ? record.template.replace(/\.md$/i, '')
          : '',
    };
  } catch {
    return DEFAULT_DAILY_CONFIG;
  }
}

export function parseTemplatesFolder(raw: string | null): string {
  if (!raw) {
    return '';
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return '';
    }
    const folder = (parsed as {folder?: unknown}).folder;
    return typeof folder === 'string' ? folder.replace(/^\/+|\/+$/g, '') : '';
  } catch {
    return '';
  }
}

/** Supports YYYY, YY, MM, DD, M, and D. Other characters are kept. */
export function formatDailyName(format: string, date: Date): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  return format
    .replace(/YYYY/g, String(year))
    .replace(/YY/g, String(year).slice(-2))
    .replace(/MM/g, String(month).padStart(2, '0'))
    .replace(/DD/g, String(day).padStart(2, '0'))
    .replace(/M/g, String(month))
    .replace(/D/g, String(day));
}

export function dailyNotePath(config: DailyNotesConfig, date: Date): string {
  const name = `${formatDailyName(config.format, date)}.md`;
  return config.folder ? `${config.folder}/${name}` : name;
}

export function fillTemplate(
  template: string,
  vars: {date: string; title: string; time: string},
): string {
  return template
    .replace(/\{\{date\}\}/g, vars.date)
    .replace(/\{\{title\}\}/g, vars.title)
    .replace(/\{\{time\}\}/g, vars.time);
}

export function todayUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

export function parseIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  if (
    date.getUTCFullYear() !== Number(match[1]) ||
    date.getUTCMonth() !== Number(match[2]) - 1 ||
    date.getUTCDate() !== Number(match[3])
  ) {
    return null;
  }
  return date;
}
