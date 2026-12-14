#!/bin/bash
# Runs once, when the MySQL data directory is first created.
#
# One schema and one login per service. Each login has privileges only on its
# own schema (plus a *_shadow schema that `prisma migrate dev` needs), so a
# service that tried to read another service's tables would get "access denied".
set -euo pipefail

create_service_db() {
  local schema="$1" login="$2" password="$3"
  mysql -uroot -p"${MYSQL_ROOT_PASSWORD}" <<SQL
CREATE DATABASE IF NOT EXISTS \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS \`${schema}_shadow\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS '${login}'@'%' IDENTIFIED BY '${password}';
GRANT ALL PRIVILEGES ON \`${schema}\`.* TO '${login}'@'%';
GRANT ALL PRIVILEGES ON \`${schema}_shadow\`.* TO '${login}'@'%';
SQL
  echo "init: ${schema} owned by ${login}"
}

create_service_db users_db  users_svc  "${USERS_DB_PASSWORD}"
create_service_db tasks_db  tasks_svc  "${TASKS_DB_PASSWORD}"
create_service_db notify_db notify_svc "${NOTIFY_DB_PASSWORD}"

mysql -uroot -p"${MYSQL_ROOT_PASSWORD}" -e "FLUSH PRIVILEGES;"
