function extractMissingColumn(error) {
  const msg = error?.message || error?.details || '';
  const pgrstMatch = /Could not find the '([^']+)' column/i.exec(msg);
  if (pgrstMatch && pgrstMatch[1]) return pgrstMatch[1];
  const pgMatch = /column "([^"]+)" of relation "[^"]+" does not exist/i.exec(msg);
  if (pgMatch && pgMatch[1]) return pgMatch[1];
  return null;
}

async function insertWithSchemaFallback(client, table, payload) {
  const current = { ...payload };
  for (let attempt = 0; attempt < 15; attempt++) {
    const { data, error } = await client
      .from(table)
      .insert(current)
      .select()
      .single();

    if (!error) {
      return { data, error: null };
    }

    const missingCol = extractMissingColumn(error);
    if (missingCol && Object.prototype.hasOwnProperty.call(current, missingCol)) {
      delete current[missingCol];
      continue;
    }

    return { data: null, error };
  }
  return { data: null, error: { message: `Unable to insert record into ${table}` } };
}

async function updateWithSchemaFallback(client, table, payload, matchCol, matchVal) {
  const current = { ...payload };
  for (let attempt = 0; attempt < 15; attempt++) {
    if (Object.keys(current).length === 0) {
      const { data } = await client
        .from(table)
        .select('*')
        .eq(matchCol, matchVal)
        .single();
      return { data: data || null, error: null };
    }

    const { data, error } = await client
      .from(table)
      .update(current)
      .eq(matchCol, matchVal)
      .select()
      .single();

    if (!error) {
      return { data, error: null };
    }

    const missingCol = extractMissingColumn(error);
    if (missingCol && Object.prototype.hasOwnProperty.call(current, missingCol)) {
      delete current[missingCol];
      continue;
    }

    return { data: null, error };
  }
  return { data: null, error: { message: `Unable to update record in ${table}` } };
}

module.exports = {
  extractMissingColumn,
  insertWithSchemaFallback,
  updateWithSchemaFallback
};
