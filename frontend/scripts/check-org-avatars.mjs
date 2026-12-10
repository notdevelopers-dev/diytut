// Звіряє ORG_AVATARS фронтенду з OrgAvatarEnum бекенду.
//
// Аватарку, якої фронтенд не знає, він показує вантажівкою (OrganizationAvatar.tsx), тож
// розбіжність нічого не ламає, але обраної іконки не видно. Тому нова іконка на бекенді без
// запису в ORG_AVATARS валить CI, а TypeScript далі вимагає для неї гліф (OrganizationAvatar.tsx)
// і назву (ORG_AVATAR_LABELS).
//
// Запуск: npm run check:org-avatars (потрібна вся тека репозиторію, не лише frontend).
import { readFileSync } from 'node:fs'

const repo = new URL('../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, repo), 'utf8')

const backendFile = 'backend/app/models/organization.py'
const frontendFile = 'frontend/src/types/organization.ts'

// Тіло класу — рядки з відступом після «class OrgAvatarEnum», до першого рядка без нього
const enumBody = read(backendFile).match(
  /^class OrgAvatarEnum\b.*\n((?:[ \t].*\n|\s*\n)*)/m,
)?.[1]
const listBody = read(frontendFile).match(
  /ORG_AVATARS = \[([\s\S]*?)\] as const/,
)?.[1]
if (!enumBody || !listBody) {
  console.error(
    `Не вдалося знайти OrgAvatarEnum у ${backendFile} чи ORG_AVATARS у ${frontendFile}`,
  )
  process.exit(1)
}

const backend = [...enumBody.matchAll(/^\s+(\w+) = enum\.auto\(\)/gm)].map(
  (m) => m[1],
)
const frontend = [...listBody.matchAll(/'(\w+)'/g)].map((m) => m[1])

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
