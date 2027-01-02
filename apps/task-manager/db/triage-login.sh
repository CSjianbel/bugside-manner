#!/bin/bash
# Creates the login of Bugside Manner, the triage tool. It can only SELECT, and only
# the columns that are granted here. Runs inside the MySQL container, on a
# database that already has its tables:
#
#   npm run triage:db
#
# Safe to run again, and needed after a migration that adds a table or a column:
# they may be readable only once this has granted them.
set -euo pipefail

LOGIN=triage_ro
# The same schemas as in triage.config.yaml.
SCHEMAS="'users_db', 'tasks_db', 'notify_db'"
# schema.Table.column, separated by spaces. MySQL can't take one column out of a
# grant, so a table with a hidden column gets a grant that names all the others.
# Add every new column that holds a secret; nothing here can recognize one.
HIDDEN_COLUMNS="users_db.User.passwordHash"

: "${TRIAGE_DB_PASSWORD:?is not set}"
if [[ "${TRIAGE_DB_PASSWORD}" == *[\'\\]* ]]; then
  echo "triage-login: TRIAGE_DB_PASSWORD can't contain a quote or a backslash." >&2
  exit 1
fi

mysql_root() {
  MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql -uroot --batch --skip-column-names "$@"
}

# If a hidden column is missing, it may have been renamed, and its new name
# would be readable. So stop here, before anything changes.
for column in ${HIDDEN_COLUMNS}; do
  found=$(mysql_root -e "SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE CONCAT_WS('.', TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME) = '${column}'")
  if [ "${found}" != 1 ]; then
    echo "triage-login: there is no column ${column}, which must stay hidden." >&2
    echo "Start the app once so its tables exist. If the column was renamed, update HIDDEN_COLUMNS." >&2
    exit 1
  fi
done

hidden_list="'${HIDDEN_COLUMNS// /\', \'}'"
grants=$(mysql_root <<SQL
SET SESSION group_concat_max_len = 1000000;
SELECT CONCAT(
  'GRANT SELECT',
  IF(SUM(hidden) = 0, '', CONCAT(' (', GROUP_CONCAT(IF(hidden, NULL, CONCAT('\`', COLUMN_NAME, '\`'))), ')')),
  ' ON \`', TABLE_SCHEMA, '\`.\`', TABLE_NAME, '\` TO ''${LOGIN}''@''%'';'
)
FROM (
  SELECT TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME,
    CONCAT_WS('.', TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME) IN (${hidden_list}) AS hidden
  FROM information_schema.COLUMNS
  -- Not views: they read with the rights of whoever made them, hidden columns included.
  JOIN information_schema.TABLES USING (TABLE_SCHEMA, TABLE_NAME)
  WHERE TABLE_SCHEMA IN (${SCHEMAS}) AND TABLE_TYPE = 'BASE TABLE'
) AS readable
GROUP BY TABLE_SCHEMA, TABLE_NAME;
SQL
)

# Starting over takes away anything the login was given in the meantime.
mysql_root <<SQL
DROP USER IF EXISTS '${LOGIN}'@'%';
CREATE USER '${LOGIN}'@'%' IDENTIFIED BY '${TRIAGE_DB_PASSWORD}';
${grants}
SQL
echo "triage-login: ${LOGIN} can read $(wc -l <<<"${grants}" | tr -d ' ') tables"
