// Звіряє NOTIFICATION_TYPES фронтенду з NotificationTypeEnum бекенду (issue #74).
//
// Тип, якого фронтенд не знає, однаково потрапить у правильний кабінет (його каже бекенд),
// але без позначки й шляху. Тож новий тип на бекенді без запису в types.ts валить CI, а
// TypeScript далі вимагає для нього позначку (utils.ts) і шлях (paths.ts).
//
// Запуск: npm run check:notification-types (потрібна вся тека репозиторію, не лише frontend).
import { readFileSync } from 'node:fs'
import { readPythonEnum, readTsStringList } from './parse-lists.mjs'

const repo = new URL('../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, repo), 'utf8')

const backendFile = 'backend/app/models/notification.py'
const frontendFile = 'frontend/src/features/notifications/types.ts'

// Члени enum з будь-якими іменами й значеннями (рядок чи auto()); незрозумілий рядок класу
// валить перевірку, а не випадає зі списку мовчки
let backend, frontend
try {
  backend = readPythonEnum(read(backendFile), 'NotificationTypeEnum')
  frontend = readTsStringList(read(frontendFile), 'NOTIFICATION_TYPES')
} catch (error) {
  console.error(
    `Не вдалося розібрати NotificationTypeEnum у ${backendFile} чи NOTIFICATION_TYPES у ${frontendFile}: ${error.message}`,
  )
  process.exit(1)
}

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
