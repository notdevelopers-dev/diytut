// Звіряє API_ERROR_CODES фронтенду з ErrorCode бекенду (app/errors.py).
//
// Код, якого фронтенд не знає, показується загальним текстом за статусом відповіді, тож
// нічого не ламається, але й точного пояснення користувач не побачить. А перейменований
// на бекенді код мовчки втратив би свій текст. Тож розбіжність валить CI, а TypeScript далі
// не дасть лишити текст для коду, якого вже немає (api-error-messages.ts).
//
// Запуск: npm run check:error-codes (потрібна вся тека репозиторію, не лише frontend).
import { readFileSync } from 'node:fs'
import { readPythonEnum, readTsStringList } from './parse-lists.mjs'

const repo = new URL('../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, repo), 'utf8')

const backendFile = 'backend/app/errors.py'
const frontendFile = 'frontend/src/lib/api-error-codes.ts'

// Члени enum з будь-якими іменами й значеннями (рядок чи auto()); незрозумілий рядок класу
// валить перевірку, а не випадає зі списку мовчки
let backend, frontend
try {
  backend = readPythonEnum(read(backendFile), 'ErrorCode')
  frontend = readTsStringList(read(frontendFile), 'API_ERROR_CODES')
} catch (error) {
  console.error(
    `Не вдалося розібрати ErrorCode у ${backendFile} чи API_ERROR_CODES у ${frontendFile}: ${error.message}`,
  )
  process.exit(1)
}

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
