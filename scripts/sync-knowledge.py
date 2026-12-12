#!/usr/bin/env python3
"""Lấy tri thức S Draw từ kho tri thức Socin (repo social) vào src/core/knowledge.json.

Kho gốc: social/docs/socin-pack/knowledge (luật, skill quy trình, thẻ mẫu, thẻ bộ phận). Gói `dist/socin-knowledge.jsonl`
đã cắt sẵn theo mục; script chỉ giữ đoạn của sản phẩm S Draw, bỏ đoạn sổ lệnh MCP (Chat đã có mô tả lệnh).

Cách dùng: python3 scripts/sync-knowledge.py <đường dẫn repo social> [nhánh hoặc commit, mặc định origin/main]
"""
import json
import subprocess
import sys
from pathlib import Path

REPO = Path(sys.argv[1] if len(sys.argv) > 1 else '../social')
REF = sys.argv[2] if len(sys.argv) > 2 else 'origin/main'
SRC = 'docs/socin-pack/knowledge/dist/socin-knowledge.jsonl'
OUT = Path(__file__).resolve().parent.parent / 'src' / 'core' / 'knowledge.json'

raw = subprocess.run(['git', '-C', str(REPO), 'show', f'{REF}:{SRC}'], check=True, capture_output=True, text=True).stdout
commit = subprocess.run(['git', '-C', str(REPO), 'rev-parse', '--short', REF], check=True, capture_output=True, text=True).stdout.strip()
chunks = []
for line in raw.splitlines():
    r = json.loads(line)
    if 'sdraw' not in (r.get('product') or []) or r['doc_id'].startswith('mcp.'):
        continue
    chunks.append({'id': r['id'], 'doc': r['doc_id'], 'title': r['title'], 'heading': r['heading'], 'type': r['type'], 'text': r['text']})
OUT.write_text(json.dumps({'source': f'samuelmastercheef/social@{commit}:{SRC}', 'chunks': chunks}, ensure_ascii=False, indent=0) + '\n', encoding='utf-8')
print(f'{len(chunks)} đoạn, {sum(len(c["text"]) for c in chunks)} ký tự → {OUT}')
