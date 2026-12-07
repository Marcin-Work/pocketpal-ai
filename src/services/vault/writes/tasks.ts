const TASK_LINE = /^(\s*(?:[-*+]|\d+\.)\s+)\[([ xX])\]\s+(.*)$/;

const stripMarker = (text: string, marker: string): string =>
  text
    .replace(new RegExp(`\\s*${marker}\\s*\\d{4}-\\d{2}-\\d{2}`), '')
    .trimEnd();

const findTask = (
  lines: string[],
  query: string,
): {index: number; prefix: string; mark: string; body: string} | null => {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return null;
  }
  const hits: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = TASK_LINE.exec(lines[i]);
    if (match && match[3].toLowerCase().includes(needle)) {
      hits.push(i);
    }
  }
  if (hits.length !== 1) {
    return null;
  }
  const match = TASK_LINE.exec(lines[hits[0]]);
  if (!match) {
    return null;
  }
  return {index: hits[0], prefix: match[1], mark: match[2], body: match[3]};
};

const replaceTask = (
  text: string,
  query: string,
  next: (task: {
    mark: string;
    body: string;
  }) => {mark: string; body: string} | null,
): string | null => {
  const lines = text.split('\n');
  const task = findTask(lines, query);
  if (!task) {
    return null;
  }
  const updated = next(task);
  if (!updated) {
    return null;
  }
  lines[task.index] = `${task.prefix}[${updated.mark}] ${updated.body}`;
  return lines.join('\n');
};

export function addTask(
  text: string,
  task: string,
  due?: string,
): string | null {
  const clean = task.trim();
  if (!clean) {
    return null;
  }
  const dueBit = due ? ` 📅 ${due}` : '';
  const line = `- [ ] ${clean}${dueBit}`;
  const base = text.length === 0 || text.endsWith('\n') ? text : `${text}\n`;
  return `${base}${line}\n`;
}

export function completeTask(
  text: string,
  query: string,
  today: string,
): string | null {
  return replaceTask(text, query, task => {
    if (task.mark.toLowerCase() === 'x') {
      return null;
    }
    const body = stripMarker(task.body, '✅');
    return {mark: 'x', body: `${body} ✅ ${today}`};
  });
}

export function uncompleteTask(text: string, query: string): string | null {
  return replaceTask(text, query, task => {
    if (task.mark === ' ') {
      return null;
    }
    return {mark: ' ', body: stripMarker(task.body, '✅')};
  });
}

export function setTaskDue(
  text: string,
  query: string,
  due: string,
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) {
    return null;
  }
  return replaceTask(text, query, task => ({
    mark: task.mark,
    body: `${stripMarker(task.body, '📅')} 📅 ${due}`,
  }));
}
