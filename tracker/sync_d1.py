"""Push a versioned lesson tracker backup to Cloudflare D1.

Usage: python sync_d1.py lesson-tracker.sqlite YOUR_D1_DATABASE
Requires Python 3.9+ and an authenticated Wrangler CLI on your PATH.
Repeating an identical backup is safe. Earlier snapshots remain available.
"""
import argparse
import hashlib
import json
import shutil
import sqlite3
import subprocess
import tempfile
from pathlib import Path

TABLES = {
    'timetable': 'id,weeks,filename',
    'activities': 'week,day,period,kind,name,place',
    'lessons': 'grp,seq,title,planned,workbook_done',
    'taught': 'grp,seq,title,actual',
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file', type=Path)
    parser.add_argument('database')
    args = parser.parse_args()
    wrangler = shutil.which('wrangler')
    if not wrangler:
        parser.error('Install Wrangler and sign in with wrangler login first.')
    if not args.file.is_file() or not args.database or args.database.startswith('-'):
        parser.error('Supply an exported SQLite file and a D1 database name.')
    with sqlite3.connect(args.file.resolve().as_uri() + '?mode=ro', uri=True) as db:
        columns = TABLES.copy()
        if any(row[1] == 'source' for row in db.execute('PRAGMA table_info(taught)')):
            columns['taught'] += ',source'
        rows = [(table, n, json.dumps(row, ensure_ascii=False))
                for table, cols in columns.items()
                for n, row in enumerate(db.execute(f'SELECT {cols} FROM {table} ORDER BY {cols}'))]
    digest = hashlib.sha256(json.dumps(rows).encode()).hexdigest()
    with tempfile.TemporaryDirectory() as tmp:
        sql = Path(tmp) / 'snapshot.sql'
        with sql.open('w', encoding='utf-8') as out:
            print('CREATE TABLE IF NOT EXISTS lesson_tracker_snapshot_rows '
                  '(snapshot TEXT, kind TEXT, ordinal INTEGER, data TEXT, PRIMARY KEY(snapshot,kind,ordinal));', file=out)
            print('CREATE TABLE IF NOT EXISTS lesson_tracker_snapshots '
                  '(snapshot TEXT PRIMARY KEY, saved_at TEXT DEFAULT CURRENT_TIMESTAMP, record_count INTEGER);', file=out)
            for table, n, data in rows:
                # Hex encoding preserves arbitrary UTF-8, including embedded quotes and line breaks.
                value = data.encode().hex()
                print(f"INSERT OR IGNORE INTO lesson_tracker_snapshot_rows VALUES('{digest}','{table}',{n},CAST(X'{value}' AS TEXT));", file=out)
            print(f"INSERT OR IGNORE INTO lesson_tracker_snapshots(snapshot,record_count) VALUES('{digest}',{len(rows)});", file=out)
        subprocess.run([wrangler, 'd1', 'execute', args.database, '--remote', '--file', str(sql)], check=True)


if __name__ == '__main__':
    main()
