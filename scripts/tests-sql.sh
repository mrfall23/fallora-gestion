#!/usr/bin/env bash
# Tests de la base de donnees : cree une base jetable, y applique le socle
# (tests/sql/00_base.sql) puis les migrations depuis 20261011, et lance chaque
# fichier tests/sql/NN_*.sql (chacun dans une transaction annulee a la fin).
#
# Il faut un Postgres local (16+) et psql. Connexion par les variables PG*
# habituelles (PGHOST, PGUSER, PGPASSWORD...). Base utilisee : $PGTEST_DB
# (fallora_tests par defaut), supprimee puis recreee a chaque lancement.
set -euo pipefail
cd "$(dirname "$0")/.."

BASE="${PGTEST_DB:-fallora_tests}"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 --no-psqlrc)

"${PSQL[@]}" -d postgres -c "drop database if exists $BASE" -c "create database $BASE" >/dev/null
"${PSQL[@]}" -d "$BASE" -f tests/sql/00_base.sql >/dev/null

for f in supabase/migrations/*.sql; do
  nom=$(basename "$f")
  [[ "$nom" < "20261011" ]] && continue   # anterieures : deja dans le socle
  if ! sortie=$("${PSQL[@]}" -d "$BASE" -f "$f" 2>&1); then
    echo "Migration en echec : $nom"; echo "$sortie" | grep -v NOTICE | head -10
    exit 1
  fi
done

echec=0
for t in tests/sql/[1-9]*.sql; do
  if sortie=$("${PSQL[@]}" -d "$BASE" -f "$t" 2>&1); then
    echo "ok    $(basename "$t")"
  else
    echo "ECHEC $(basename "$t")"; echo "$sortie" | grep -E "ERROR|ECHEC" | head -5
    echec=1
  fi
done

"${PSQL[@]}" -d postgres -c "drop database if exists $BASE" >/dev/null
exit $echec
