// Звіряє пошту підтримки й строк перевірки організації фронтенду з бекендом.
//
// Бекенд пише їх у сповіщеннях (app/notifications.py), а кабінет і форма організації — у
// плашках (frontend/src/features/organizations/utils.ts). Якщо змінити значення лише з
// одного боку, сповіщення й кабінет казатимуть різне, тож розбіжність валить CI.
//
// Запуск: npm run check:support-constants (потрібна вся тека репозиторію, не лише frontend).
import { readFileSync } from 'node:fs'

const repo = new URL('../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, repo), 'utf8')

const backendFile = 'backend/app/notifications.py'
const frontendFile = 'frontend/src/features/organizations/utils.ts'
const NAMES = ['SUPPORT_EMAIL', 'REVIEW_TERM']

const backend = read(backendFile)
const frontend = read(frontendFile)
let failed = false
for (const name of NAMES) {
  const backendValue = backend.match(
    new RegExp(`^${name} = "([^"]*)"`, 'm'),
  )?.[1]
  const frontendValue = frontend.match(
    new RegExp(`^export const ${name} = '([^']*)'`, 'm'),
  )?.[1]
  if (backendValue === undefined || frontendValue === undefined) {
    console.error(
      `Не вдалося знайти ${name} у ${backendFile} чи ${frontendFile}`,
    )
    failed = true
  } else if (backendValue !== frontendValue) {
    console.error(
      `${name} різняться: «${backendValue}» у ${backendFile} і «${frontendValue}» у ${frontendFile}`,
    )
    failed = true
  }
}
if (failed) process.exit(1)
console.log(`Константи підтримки збігаються (${NAMES.length})`)
