// Звіряє NOTIFICATION_TYPES фронтенду з NotificationTypeEnum бекенду (issue #74).
//
// Тип, якого фронтенд не знає, однаково потрапить у правильний кабінет (його каже бекенд),
// але без позначки й шляху. Тож новий тип на бекенді без запису в types.ts валить CI, а
// TypeScript далі вимагає для нього позначку (utils.ts) і шлях (paths.ts).
//
// Запуск: npm run check:notification-types (потрібна вся тека репозиторію, не лише frontend).
import { readFileSync } from 'node:fs'

const repo = new URL('../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, repo), 'utf8')

const backendFile = 'backend/app/models/notification.py'
const frontendFile = 'frontend/src/features/notifications/types.ts'

// Тіло класу — рядки з відступом після «class NotificationTypeEnum», до першого рядка без нього
const enumBody = read(backendFile).match(
  /^class NotificationTypeEnum\b.*\n((?:[ \t].*\n|\s*\n)*)/m,
)?.[1]
const listBody = read(frontendFile).match(
  /NOTIFICATION_TYPES = \[([\s\S]*?)\] as const/,
)?.[1]
if (!enumBody || !listBody) {
  console.error(
    `Не вдалося знайти NotificationTypeEnum у ${backendFile} чи NOTIFICATION_TYPES у ${frontendFile}`,
  )
  process.exit(1)
}

const backend = [...enumBody.matchAll(/^\s+(\w+) = enum\.auto\(\)/gm)].map(
  (m) => m[1],
)
const frontend = [...listBody.matchAll(/'(\w+)'/g)].map((m) => m[1])

const missing = backend.filter((type) => !frontend.includes(type))
const extra = frontend.filter((type) => !backend.includes(type))
if (missing.length > 0 || extra.length > 0) {
  if (missing.length > 0)
    console.error(`Немає у ${frontendFile}: ${missing.join(', ')}`)
  if (extra.length > 0)
    console.error(`Немає в ${backendFile}: ${extra.join(', ')}`)
  console.error(
    'Додайте тип і в NOTIFICATION_TYPES, і позначку (utils.ts) та шлях (paths.ts).',
  )
  process.exit(1)
}
if (backend.join() !== frontend.join()) {
  console.error(
    `Типи збігаються, але порядок інший: тримайте NOTIFICATION_TYPES у порядку NotificationTypeEnum`,
  )
  process.exit(1)
}
console.log(`Типи сповіщень збігаються (${backend.length})`)
