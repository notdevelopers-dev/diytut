// Звіряє ORG_AVATARS фронтенду з OrgAvatarEnum бекенду.
//
// Аватарку, якої фронтенд не знає, він показує вантажівкою (OrganizationAvatar.tsx), тож
// розбіжність нічого не ламає, але обраної іконки не видно. Тому нова іконка на бекенді без
// запису в ORG_AVATARS валить CI, а TypeScript далі вимагає для неї гліф (OrganizationAvatar.tsx)
// і назву (ORG_AVATAR_LABELS).
//
// Запуск: npm run check:org-avatars (потрібна вся тека репозиторію, не лише frontend).
import { readFileSync } from 'node:fs'
import { readPythonEnum, readTsStringList } from './parse-lists.mjs'

const repo = new URL('../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, repo), 'utf8')

const backendFile = 'backend/app/models/organization.py'
const frontendFile = 'frontend/src/types/organization.ts'

// Члени enum з будь-якими іменами й значеннями (рядок чи auto()); незрозумілий рядок класу
// валить перевірку, а не випадає зі списку мовчки
let backend, frontend
try {
  backend = readPythonEnum(read(backendFile), 'OrgAvatarEnum')
  frontend = readTsStringList(read(frontendFile), 'ORG_AVATARS')
} catch (error) {
  console.error(
    `Не вдалося розібрати OrgAvatarEnum у ${backendFile} чи ORG_AVATARS у ${frontendFile}: ${error.message}`,
  )
  process.exit(1)
}

const missing = backend.filter((avatar) => !frontend.includes(avatar))
const extra = frontend.filter((avatar) => !backend.includes(avatar))
if (missing.length > 0 || extra.length > 0) {
  if (missing.length > 0)
    console.error(`Немає у ${frontendFile}: ${missing.join(', ')}`)
  if (extra.length > 0)
    console.error(`Немає в ${backendFile}: ${extra.join(', ')}`)
  console.error(
    'Додайте аватарку і в ORG_AVATARS, і гліф (OrganizationAvatar.tsx) та назву (ORG_AVATAR_LABELS).',
  )
  process.exit(1)
}
if (backend.join() !== frontend.join()) {
  console.error(
    'Аватарки збігаються, але порядок інший: тримайте ORG_AVATARS у порядку OrgAvatarEnum',
  )
  process.exit(1)
}
console.log(`Аватарки організацій збігаються (${backend.length})`)
