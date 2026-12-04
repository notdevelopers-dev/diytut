// Звіряє API_ERROR_CODES фронтенду з ErrorCode бекенду (app/errors.py).
//
// Код, якого фронтенд не знає, показується загальним текстом за статусом відповіді, тож
// нічого не ламається, але й точного пояснення користувач не побачить. А перейменований
// на бекенді код мовчки втратив би свій текст. Тож розбіжність валить CI, а TypeScript далі
// не дасть лишити текст для коду, якого вже немає (api-error-messages.ts).
//
// Запуск: npm run check:error-codes (потрібна вся тека репозиторію, не лише frontend).
import { readFileSync } from 'node:fs'

const repo = new URL('../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, repo), 'utf8')

const backendFile = 'backend/app/errors.py'
const frontendFile = 'frontend/src/lib/api-error-codes.ts'

// Тіло класу — рядки з відступом після «class ErrorCode», до першого рядка без нього
const enumBody = read(backendFile).match(
  /^class ErrorCode\b.*\n((?:[ \t].*\n|\s*\n)*)/m,
)?.[1]
const listBody = read(frontendFile).match(
  /API_ERROR_CODES = \[([\s\S]*?)\] as const/,
)?.[1]
if (!enumBody || !listBody) {
  console.error(
    `Не вдалося знайти ErrorCode у ${backendFile} чи API_ERROR_CODES у ${frontendFile}`,
  )
  process.exit(1)
}

const backend = [...enumBody.matchAll(/^\s+[A-Z_]+ = "(\w+)"/gm)].map(
  (m) => m[1],
)
const frontend = [...listBody.matchAll(/'(\w+)'/g)].map((m) => m[1])

const missing = backend.filter((code) => !frontend.includes(code))
const extra = frontend.filter((code) => !backend.includes(code))
if (missing.length > 0 || extra.length > 0) {
  if (missing.length > 0)
    console.error(`Немає у ${frontendFile}: ${missing.join(', ')}`)
  if (extra.length > 0)
    console.error(`Немає в ${backendFile}: ${extra.join(', ')}`)
  console.error(
    'Додайте код в API_ERROR_CODES і, якщо користувач може його побачити, текст в api-error-messages.ts.',
  )
  process.exit(1)
}
if (backend.join() !== frontend.join()) {
  console.error(
    'Коди збігаються, але порядок інший: тримайте API_ERROR_CODES у порядку ErrorCode',
  )
  process.exit(1)
}
console.log(`Коди помилок збігаються (${backend.length})`)
