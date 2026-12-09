/** Pecah SQL jadi statement, aman untuk titik koma di dalam string dan komentar. */
export function splitSql(sql) {
  const statements = [];
  let current = '';
  let inString = false;
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];
    if (!inString && char === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end;
      current += '\n';
      continue;
    }
    if (char === "'") {
      if (inString && sql[i + 1] === "'") {
        current += "''";
        i++;
        continue;
      }
      inString = !inString;
    }
    if (char === ';' && !inString) {
      if (current.trim()) statements.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (inString) throw new Error('SQL tidak valid: ada string yang tidak ditutup.');
  if (current.trim()) statements.push(current.trim());
  return statements;
}
