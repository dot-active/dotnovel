// UI text comes from messages/*.json, so selectors follow copy changes.
import fs from 'node:fs'
import path from 'node:path'
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..')
export const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'messages/en.json'), 'utf8'))
export const zhCN = JSON.parse(fs.readFileSync(path.join(ROOT, 'messages/zh-CN.json'), 'utf8'))
