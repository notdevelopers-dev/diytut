"""Демо-дані для показу MVP (SCRUM-188): організації, проєкти, заявки, години, відгуки й сповіщення.

Додає користувачів, три схвалені організації й дві на перевірці, проєкти в усіх станах
(опубліковані, чернетка, скасований, завершені з годинами й відгуками, а також минулий, де
участь ще не підтвердили — для показу нарахування годин), заявки з різними статусами й
сповіщення про все це. Міста вже є в БД: їх заливає міграція.

Сюжет показу (кабінет Олени, власниці «Зелений Київ») описано в backend/README.md, «Демо-дані»:
кілька організацій у меню, зокрема одна на перевірці; команда з вбудованими й власною роллю;
заявки на вступ із супровідними листами; заявки на проєкт на розгляді, відхилені й в ігнорі;
завершений проєкт з відгуками й учасником, якому години ще не нараховано.

Дати рахуються від моменту показу (--at, за замовчуванням — момент запуску) за київським
часом і йдуть одна за одною: реєстрація → організація → схвалення → публікація → заявки →
розгляд → години → відгуки. Події — на круглий час у дні, коли їх справді проводять (толока
в суботу о 10:00), дії людей — у «живий» час (заявку подано о 11:42). Свіжі сповіщення
(останні дві доби до показу) непрочитані.

    docker compose exec api uv run python -m scripts.seed_demo         # локально
    docker compose exec api python -m scripts.seed_demo --server \\
        --at "2026-12-14 11:00" --as admin=you@gmail.com --as olena=colleague@gmail.com
    docker compose exec api python -m scripts.seed_demo --remove       # прибрати демо-дані

--as РОЛЬ=ПОШТА віддає роль із сюжету справжньому акаунту, який уже ввійшов через Google і
зареєструвався: на сервері немає dev-входу, тож демо-акаунтами там не увійти. Скрипт
ідемпотентний: якщо демо-дані вже є, нічого не змінює; щоб засіяти заново (наприклад, з
іншим --at), спершу запустіть його з --remove.
"""

import argparse
import asyncio
import random
import sys
from calendar import FRIDAY, MONDAY, SATURDAY, SUNDAY, TUESDAY, WEDNESDAY
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import delete, func, or_, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession

from app import storage
from app.config import settings
from app.db import DbSessionLocal
from app.models import (
    AdminAction,
    AdminActionEnum,
    Attendance,
    City,
    ExperienceLevelEnum,
    Feedback,
    FeedbackTargetEnum,
    GenderEnum,
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    Notification,
    NotificationTypeEnum,
    Organization,
    OrganizationIgnoredUser,
    OrganizationMember,
    OrganizationRole,
    OrgAvatarEnum,
    OrgMemberRoleEnum,
    OrgPermissionEnum,
    OrgStatusEnum,
    Project,
    ProjectCategoryEnum,
    ProjectStatusEnum,
    RoleEnum,
    User,
)
from app.models.experience import level_for_hours, meets_level
from app.models.project import EVENT_TIMEZONE
from app.notifications import NotificationPayload, create_notification
from app.schemas.organizations import edrpou_check_digit
from app.services.attendances import LEVEL_LABELS
from app.services.organizations import add_default_roles, owner_ids, permitted_member_ids
from app.services.project_join_requests import get_confirmed_hours

ADMIN_EMAIL = "demo.admin@example.com"
MINOR_AGE = 16
# Сповіщення, свіжіші за це на момент показу, лишаються непрочитаними: їх і видно на демо
UNREAD_FOR = timedelta(days=2)
# Ролі, які не можна віддати справжньому акаунту: сюжет залежить від профілю
UNCLAIMABLE = {"kateryna": "неповнолітня зі згодою батьків: сюжет залежить від її віку"}


@dataclass(frozen=True)
class DemoUser:
    key: str
    first_name: str
    last_name: str
    gender: GenderEnum
    # None — неповнолітня: їй MINOR_AGE років на момент показу, хоч би коли його проводили
    birth_date: date | None
    city: str
    # Реєстрація: за скільки днів до показу і о котрій за Києвом
    registered: tuple[int, str]
    bio: str | None = None
    admin: bool = False


USERS = (
    DemoUser(
        "admin",
        "Марина",
        "Адміністраторка",
        GenderEnum.female,
        date(1992, 4, 2),
        "Київ",
        registered=(150, "10:05"),
        admin=True,
    ),
    DemoUser(
        "olena",
        "Олена",
        "Коваль",
        GenderEnum.female,
        date(1988, 6, 14),
        "Київ",
        registered=(120, "19:42"),
        bio="Координую екологічні толоки з 2019 року.",
    ),
    DemoUser(
        "maksym",
        "Максим",
        "Ткаченко",
        GenderEnum.male,
        date(1995, 1, 23),
        "Київ",
        registered=(110, "21:16"),
    ),
    DemoUser(
        "andriy",
        "Андрій",
        "Мельник",
        GenderEnum.male,
        date(1985, 11, 3),
        "Львів",
        registered=(115, "08:37"),
        bio="Ветеринар, засновник притулку.",
    ),
    DemoUser(
        "iryna",
        "Ірина",
        "Бондар",
        GenderEnum.female,
        date(1990, 9, 30),
        "Харків",
        registered=(112, "22:03"),
        bio="Вчителька математики.",
    ),
    DemoUser(
        "taras",
        "Тарас",
        "Шевчук",
        GenderEnum.male,
        date(1983, 3, 9),
        "Дніпро",
        registered=(2, "18:24"),
    ),
    DemoUser(
        "sofiia",
        "Софія",
        "Лисенко",
        GenderEnum.female,
        date(2001, 5, 17),
        "Київ",
        registered=(85, "12:51"),
        bio="Люблю природу й дітей.",
    ),
    DemoUser(
        "dmytro",
        "Дмитро",
        "Савченко",
        GenderEnum.male,
        date(1999, 12, 1),
        "Київ",
        registered=(45, "23:08"),
    ),
    DemoUser(
        "kateryna",
        "Катерина",
        "Іваненко",
        GenderEnum.female,
        None,
        "Львів",
        registered=(14, "16:20"),
        bio="Навчаюся в 10 класі, люблю тварин.",
    ),
    DemoUser(
        "bohdan",
        "Богдан",
        "Кравченко",
        GenderEnum.male,
        date(1997, 7, 7),
        "Львів",
        registered=(50, "09:47"),
    ),
    DemoUser(
        "yuliia",
        "Юлія",
        "Олійник",
        GenderEnum.female,
        date(2003, 10, 20),
        "Київ",
        registered=(33, "20:31"),
    ),
    DemoUser(
        "oleksii",
        "Олексій",
        "Руденко",
        GenderEnum.male,
        date(1994, 8, 8),
        "Харків",
        registered=(80, "17:12"),
    ),
    DemoUser(
        "nataliia",
        "Наталія",
        "Гончаренко",
        GenderEnum.female,
        date(1979, 1, 5),
        "Харків",
        registered=(90, "07:58"),
        bio="Педагогиня, вожата дитячих таборів.",
    ),
    DemoUser(
        "ivan",
        "Іван",
        "Петренко",
        GenderEnum.male,
        date(2000, 4, 25),
        "Львів",
        registered=(16, "13:26"),
    ),
    # Команда «Зелений Київ»: власна роль «Координатор» і базова «Учасник»
    DemoUser(
        "viktoriia",
        "Вікторія",
        "Мороз",
        GenderEnum.female,
        date(1993, 2, 11),
        "Київ",
        registered=(95, "18:33"),
        bio="Координую волонтерів на толоках.",
    ),
    DemoUser(
        "roman",
        "Роман",
        "Литвин",
        GenderEnum.male,
        date(1998, 6, 2),
        "Київ",
        registered=(70, "20:12"),
    ),
    # Заявки на толоку: Павло — на розгляді, Артем — в ігнорі організації
    DemoUser(
        "pavlo",
        "Павло",
        "Захарченко",
        GenderEnum.male,
        date(1996, 9, 14),
        "Київ",
        registered=(40, "19:21"),
    ),
    DemoUser(
        "artem",
        "Артем",
        "Кузьменко",
        GenderEnum.male,
        date(1991, 12, 19),
        "Київ",
        registered=(60, "14:48"),
    ),
)
USER_KEYS = tuple(spec.key for spec in USERS)


def demo_email(key: str) -> str:
    return ADMIN_EMAIL if key == "admin" else f"demo.{key}@example.com"


DEMO_EMAILS = tuple(demo_email(key) for key in USER_KEYS)


def edrpou(prefix: str) -> str:
    """Код ЄДРПОУ з prefix (7 цифр) і правильною контрольною цифрою: її перевіряє форма."""
    return f"{prefix}{edrpou_check_digit(f'{prefix}0')}"


# Коди демо-організацій: за ними --remove знаходить, що прибрати. Вони показуються на
# публічній сторінці організації, тож не мають збігатися з кодами справжніх юросіб
DEMO_CODES = tuple(
    edrpou(prefix) for prefix in ("4999101", "4999102", "4999103", "4999104", "4999105")
)

# Права власної ролі «Координатор» у «Зелений Київ»: веде заявки, проєкти й години, але не
# змінює профіль організації, її склад і ролі
COORDINATOR_RIGHTS = (
    OrgPermissionEnum.review_requests,
    OrgPermissionEnum.manage_projects,
    OrgPermissionEnum.credit_hours,
    OrgPermissionEnum.leave_reviews,
)

# Супровідні листи заявок на розгляді: на демо їх відкривають кнопкою «Переглянути»
MESSAGES = {
    "sofiia": "Волонтерю з екологічними проєктами вже кілька років: табір, ярмарок "
    "прилаштування, висадка дерев із вами. Хочу допомагати регулярно й беру на себе "
    "реєстрацію учасників на толоках.",
    "nataliia": "Педагогиня з Харкова, тепер живу в Києві. Можу проводити екоуроки для "
    "дітей під час ваших акцій і маю досвід роботи з групами.",
    "bohdan": "Маю власні рукавички й граблі, можу привезти ще двох друзів.",
    "ivan": "Хочу долучитися! Вперше на толоці, але дуже мотивований.",
    "pavlo": "Живу поруч із парком і щодня бачу, скільки там сміття. Готовий прийти "
    "раніше й допомогти з інвентарем.",
    "yuliia": "Цікавлюся сортуванням, хочу навчитися й розповідати іншим.",
}

# Тексти відгуків: різні, щоб на сторінці організації й у картці волонтера вони не
# повторювалися; за оцінкою, щоб «4» не звучала як «5»
PROJECT_COMMENTS = {
    5: (
        "Чудова організація, приємна команда.",
        "Усе чітко: інструктаж, інвентар і гарячий чай наприкінці.",
        "Відчуття, що робиш справжню справу. Дякую команді!",
        "Організатори весь час на зв'язку, задачі зрозумілі. Прийду ще!",
    ),
    4: (
        "Трохи затягнули зі стартом, але загалом дуже сподобалося.",
        "Добре організовано, хоча інвентарю на всіх не вистачило.",
    ),
}
VOLUNTEER_COMMENTS = {
    5: (
        "Відповідальна людина: усе зроблено вчасно й акуратно.",
        "Взяли на себе найважчу ділянку, дуже дякуємо!",
        "Ініціативність і добрий настрій — з такими волонтерами легко.",
        "Допомогли з організацією інших учасників, радо покличемо ще.",
    ),
    4: (
        "Добре впоралися із завданням, наступного разу чекаємо раніше.",
        "Сумлінна робота, варто уважніше слухати інструктаж.",
    ),
}


def minor_birth_date(today: date) -> date:
    """Дата народження того, кому сьогодні MINOR_AGE років і ще кілька місяців."""
    # День не більший за 28: 29 лютого може не бути в році народження
    birthday = today.replace(year=today.year - MINOR_AGE, day=min(today.day, 28))
    return birthday - timedelta(days=90)


def _format_hours(hours: Decimal) -> str:
    # 2.00 → «2», 3.50 → «3.5», як у сповіщеннях застосунку
    return format(hours.normalize(), "f")


class SeedError(Exception):
    """Скрипт не може засіяти дані: повідомлення — для того, хто його запустив."""


class Clock:
    """Моменти демо відносно anchor — моменту показу.

    День і час задаються за київським часом, як їх назвали б люди; у БД ідуть в UTC.
    """

    def __init__(self, anchor: datetime) -> None:
        self.anchor = anchor
        self.today = anchor.astimezone(EVENT_TIMEZONE).date()

    @staticmethod
    def on(day: date, at: str) -> datetime:
        hour, minute = map(int, at.split(":"))
        return datetime.combine(day, time(hour, minute), EVENT_TIMEZONE).astimezone(UTC)

    @staticmethod
    def day_of(moment: datetime) -> date:
        return moment.astimezone(EVENT_TIMEZONE).date()

    def ago(self, days: int, at: str) -> datetime:
        """За days днів до дня показу (days ≥ 1, тож завжди раніше за нього)."""
        if days < 1:
            raise ValueError("ago() лише для минулих днів: інакше момент може бути після показу")
        return self.on(self.today - timedelta(days=days), at)

    def before(self, moment: datetime, days: int, at: str) -> datetime:
        """За days днів до дня moment."""
        return self.on(self.day_of(moment) - timedelta(days=days), at)

    def next(self, weekday: int, at: str, *, at_least: int) -> datetime:
        """Найближчий день тижня weekday щонайменше через at_least днів після показу."""
        day = self.today + timedelta(days=at_least)
        return self.on(day + timedelta(days=(weekday - day.weekday()) % 7), at)

    def last(self, weekday: int, at: str, *, at_least: int) -> datetime:
        """Останній день тижня weekday щонайменше за at_least днів до показу."""
        day = self.today - timedelta(days=at_least)
        return self.on(day - timedelta(days=(day.weekday() - weekday) % 7), at)

    @staticmethod
    def between(key: str, lo: datetime, hi: datetime) -> datetime:
        """«Живий» момент між lo і hi, удень за Києвом (8:00–22:59); той самий для того
        самого key, тож кожен запуск дає ту саму картину відносно моменту показу.

        Якщо проміжок цілком припадає на ніч, момент лишається нічним.
        """
        if lo >= hi:
            raise ValueError(f"{key}: порожній проміжок {lo} — {hi}")
        rng = random.Random(key)
        for _ in range(50):
            moment = lo + (hi - lo) * rng.random()
            if 8 <= moment.astimezone(EVENT_TIMEZONE).hour <= 22:
                break
        return moment.replace(microsecond=0)


@dataclass
class SeedResult:
    anchor: datetime
    # Роль із сюжету → пошта справжнього акаунта, якому її віддано (--as)
    claimed: dict[str, str] = field(default_factory=dict)
    # Справжні акаунти, які щойно стали адміністраторами платформи
    granted_admin: list[str] = field(default_factory=list)


@dataclass
class Removed:
    users: int = 0
    organizations: int = 0
    projects: int = 0
    # Обкладинки, завантажені під час репетиції: файли видаляються після commit
    cover_keys: list[str] = field(default_factory=list)


async def _cities(session: AsyncSession, names: set[str]) -> dict[str, int]:
    rows = await session.execute(select(City.name, City.id).where(City.name.in_(names)))
    found = {name: city_id for name, city_id in rows}
    missing = names - found.keys()
    if missing:
        raise SeedError(f"Немає міст {sorted(missing)}: спершу застосуйте міграції")
    return found


async def _claimed_users(
    session: AsyncSession, claims: Sequence[tuple[str, str]]
) -> dict[str, User]:
    """Справжні акаунти для ролей із --as; будь-яка помилка — SeedError до запису в БД."""
    roles = [role for role, _ in claims]
    emails = [email.lower() for _, email in claims]
    for role in roles:
        if role not in USER_KEYS:
            raise SeedError(f"Немає ролі «{role}». Ролі: {', '.join(USER_KEYS)}")
        if role in UNCLAIMABLE:
            raise SeedError(f"Роль «{role}» не можна віддати акаунту: {UNCLAIMABLE[role]}")
    if len(set(roles)) != len(roles):
        raise SeedError("Кожну роль можна віддати лише одному акаунту")
    if len(set(emails)) != len(emails):
        raise SeedError(
            "Один акаунт може отримати лише одну роль: інакше він писав би відгуки сам про себе"
        )
    if demo := set(emails) & set(DEMO_EMAILS):
        raise SeedError(f"{', '.join(sorted(demo))} — демо-акаунти, їх --as не потребує")
    users = {
        user.email.lower(): user
        for user in await session.scalars(select(User).where(func.lower(User.email).in_(emails)))
    }
    if missing := [email for email in emails if email not in users]:
        raise SeedError(
            f"Немає користувачів {', '.join(missing)}: спершу увійдіть через Google "
            "і зареєструйтеся, а тоді запустіть скрипт знову"
        )
    return {role: users[email] for role, email in zip(roles, emails, strict=True)}


async def _already_seeded(session: AsyncSession) -> bool:
    user = await session.scalar(select(User.id).where(User.email.in_(DEMO_EMAILS)).limit(1))
    organization = await session.scalar(
        select(Organization.id).where(Organization.edrpou.in_(DEMO_CODES)).limit(1)
    )
    return user is not None or organization is not None


class _Seeder:
    def __init__(
        self,
        session: AsyncSession,
        cities: dict[str, int],
        clock: Clock,
        claimed: dict[str, User],
    ) -> None:
        self.session = session
        self.cities = cities
        self.clock = clock
        self.claimed = claimed
        self.users: dict[str, User] = {}
        self.organizations: dict[int, Organization] = {}
        # Підтверджені години кожного учасника: за ними — сповіщення про новий рівень
        self.hours: dict[int, Decimal] = {}
        self.granted_admin: list[str] = []
        # Скільки відгуків з кожною оцінкою вже написано: за цим обирається наступний текст
        self.comments_used: dict[tuple[str, int], int] = {}

    def comment(self, kind: str, rating: int) -> str:
        texts = (PROJECT_COMMENTS if kind == "project" else VOLUNTEER_COMMENTS)[min(rating, 5)]
        used = self.comments_used.get((kind, rating), 0)
        self.comments_used[(kind, rating)] = used + 1
        return texts[used % len(texts)]

    def notify(
        self,
        user_id: int,
        type_: NotificationTypeEnum,
        title: str,
        message: str,
        at: datetime,
        payload: NotificationPayload | None = None,
        *,
        organization: Organization | None = None,
    ) -> None:
        """Сповіщення, яке застосунок надіслав би в момент at; тексти — як у сервісах."""
        notification = create_notification(
            self.session,
            user_id,
            type_,
            title,
            message,
            payload,
            audience_organization_id=organization.id if organization else None,
        )
        notification.created_at = at
        notification.is_read = at < self.clock.anchor - UNREAD_FOR

    async def _member_ids(self, organization: Organization, right: OrgPermissionEnum) -> list[int]:
        return list(await self.session.scalars(permitted_member_ids(organization.id, right)))

    async def users_(self) -> None:
        today = self.clock.today
        for n, spec in enumerate(USERS, start=1):
            if spec.key in self.claimed:
                user = self.claimed[spec.key]
                if spec.admin and user.platform_role != RoleEnum.admin:
                    user.platform_role = RoleEnum.admin
                    self.granted_admin.append(user.email)
                self.users[spec.key] = user
                continue
            registered = self.clock.ago(*spec.registered)
            # Анкету реєстрації заповнюють за кілька хвилин після входу через Google
            completed = registered + timedelta(minutes=4 + n % 5)
            user = User(
                email=demo_email(spec.key),
                first_name=spec.first_name,
                last_name=spec.last_name,
                nickname=f"demo_{spec.key}",
                phone=f"+3806700000{n:02d}",
                birth_date=spec.birth_date or minor_birth_date(today),
                gender=spec.gender,
                city_id=self.cities[spec.city],
                bio=spec.bio,
                platform_role=RoleEnum.admin if spec.admin else RoleEnum.user,
                # Неповнолітня (Катерина) реєструється зі згодою батьків
                parental_consent=spec.birth_date is None,
                profile_completed_at=completed,
                terms_consent_date=self.clock.day_of(completed),
                personal_data_consent_date=self.clock.day_of(completed),
                created_at=registered,
                updated_at=completed,
            )
            self.session.add(user)
            self.users[spec.key] = user
        await self.session.flush()
        # Справжні акаунти з --as могли вже мати години
        self.hours = await get_confirmed_hours(self.session, [u.id for u in self.users.values()])

    async def organization(
        self,
        owner: str,
        *,
        name: str,
        slug: str,
        city: str,
        code: str,
        phone: str,
        description: str,
        created: datetime,
        reviewed: datetime | None = None,
        avatar: OrgAvatarEnum = OrgAvatarEnum.truck,
        custom_roles: tuple[tuple[str, tuple[OrgPermissionEnum, ...], datetime], ...] = (),
        members: tuple[tuple[str, OrgMemberRoleEnum | str, datetime], ...] = (),
    ) -> Organization:
        """Організація: подана в created, схвалена адміністратором у reviewed (або чекає).

        members — інші учасники: ключ вбудованої ролі або назва власної з custom_roles і дата
        вступу.
        """
        admin = self.users["admin"]
        organization = Organization(
            name=name,
            email=f"{slug}@example.com",
            phone=phone,
            city_id=self.cities[city],
            description=description,
            edrpou=code,
            website="https://example.com",
            avatar=avatar,
            status=OrgStatusEnum.approved if reviewed else OrgStatusEnum.pending,
            created_by=self.users[owner].id,
            reviewed_by=admin.id if reviewed else None,
            reviewed_at=reviewed,
            created_at=created,
            submitted_at=created,
            updated_at=reviewed or created,
        )
        roles: dict[OrgMemberRoleEnum | str, OrganizationRole] = dict(
            add_default_roles(organization)
        )
        for role_name, rights, role_created in custom_roles:
            role = OrganizationRole(
                name=role_name,
                permissions=[right.value for right in rights],
                created_at=role_created,
            )
            organization.roles.append(role)
            roles[role_name] = role
        organization.members.append(
            OrganizationMember(
                user_id=self.users[owner].id,
                role=roles[OrgMemberRoleEnum.owner],
                joined_at=created,
            )
        )
        for key, role_key, joined in members:
            organization.members.append(
                OrganizationMember(
                    user_id=self.users[key].id, role=roles[role_key], joined_at=joined
                )
            )
        self.session.add(organization)
        await self.session.flush()
        self.organizations[organization.id] = organization

        payload: NotificationPayload = {"organization_id": organization.id}
        platform_admins = await self.session.scalars(
            select(User.id).where(User.platform_role == RoleEnum.admin).order_by(User.id)
        )
        for admin_id in platform_admins:
            self.notify(
                admin_id,
                NotificationTypeEnum.organization_submitted,
                "Нова заявка організації",
                f"Організація «{name}» чекає на перевірку.",
                created,
                payload,
            )
        if reviewed:
            self.session.add(
                AdminAction(
                    admin_id=admin.id,
                    action=AdminActionEnum.organization_approved,
                    organization_id=organization.id,
                    object_name=name,
                    created_at=reviewed,
                )
            )
            for owner_id in await self.session.scalars(owner_ids(organization.id)):
                self.notify(
                    owner_id,
                    NotificationTypeEnum.organization_approved,
                    "Організацію схвалено",
                    f"Організацію «{name}» перевірено: тепер можна публікувати проєкти.",
                    reviewed,
                    payload,
                    organization=organization,
                )
        return organization

    async def project(
        self,
        organization: Organization,
        *,
        title: str,
        description: str,
        starts: datetime,
        duration: timedelta,
        created: datetime,
        published: datetime | None,
        status: ProjectStatusEnum = ProjectStatusEnum.published,
        online: bool = False,
        city: str | None = None,
        address: str | None = None,
        capacity: int = 15,
        hours: str = "4",
        categories: tuple[ProjectCategoryEnum, ...] = (ProjectCategoryEnum.other,),
        tags: tuple[str, ...] = (),
        adult_only: bool = False,
        level: ExperienceLevelEnum = ExperienceLevelEnum.novice,
        cancelled: datetime | None = None,
        cancel_reason: str | None = None,
    ) -> Project:
        project = Project(
            organization_id=organization.id,
            title=title,
            description=description,
            starts_at=starts,
            ends_at=starts + duration,
            is_online=online,
            city_id=self.cities[city] if city else None,
            address=address,
            capacity=capacity,
            volunteer_hours=Decimal(hours),
            is_adult_only=adult_only,
            experience_level=level,
            categories=[c.value for c in categories],
            tags=list(tags),
            status=status,
            published_at=published,
            cancel_reason=cancel_reason,
            cancelled_at=cancelled,
            created_at=created,
            updated_at=cancelled or published or created,
        )
        self.session.add(project)
        await self.session.flush()
        return project

    async def requests(
        self,
        project: Project,
        reviewer: str,
        *,
        accepted: tuple[str, ...] = (),
        rejected: tuple[str, ...] = (),
        pending: tuple[str, ...] = (),
        ignored: tuple[str, ...] = (),
        fresh: tuple[str, ...] = (),
    ) -> None:
        """Заявки на проєкт між публікацією й подією (або показом, якщо подія попереду).

        Розглянуті подано раніше, ніж ті, що чекають: свіжі заявки — останні дві доби.
        ignored — відхилені з ігнором: волонтер потрапляє в ігнор організації. fresh — ті з
        accepted, кого прийняли за останні дві доби: сповіщення про це ще непрочитане.
        """
        anchor = self.clock.anchor
        organization = self.organizations[project.organization_id]
        upcoming = project.starts_at > anchor
        if pending and not upcoming:
            raise ValueError(f"{project.title}: заявки на розгляді бувають лише до події")
        # Розглянуті — до останніх двох діб перед показом або за кілька годин до події
        decided_until = anchor - UNREAD_FOR if upcoming else project.starts_at - timedelta(hours=3)
        review_until = anchor - timedelta(hours=1) if upcoming else project.starts_at
        organizer_ids = await self._member_ids(organization, OrgPermissionEnum.review_requests)

        if unknown := set(fresh) - set(accepted):
            raise ValueError(f"{project.title}: fresh лише для прийнятих, а не {unknown}")
        by_status = (
            (JoinRequestStatusEnum.accepted, accepted),
            (JoinRequestStatusEnum.rejected, rejected + ignored),
            (JoinRequestStatusEnum.pending, pending),
        )
        for status, keys in by_status:
            for key in keys:
                user = self.users[key]
                # Справжній акаунт з --as міг зареєструватися вчора: його дату не враховуємо
                registered = None if user in self.claimed.values() else user.created_at
                since = max(project.published_at, registered or project.published_at)
                since += timedelta(hours=1)
                if status == JoinRequestStatusEnum.pending:
                    since = max(since, anchor - UNREAD_FOR)
                    until = anchor - timedelta(hours=1)
                elif key in fresh:
                    since = max(since, anchor - UNREAD_FOR)
                    until = anchor - timedelta(hours=3)
                else:
                    until = decided_until
                rng_key = f"{project.title}/{key}"
                submitted = self.clock.between(f"{rng_key}/submitted", since, until)
                reviewed = None
                if status != JoinRequestStatusEnum.pending:
                    reviewed = self.clock.between(
                        f"{rng_key}/reviewed",
                        submitted + timedelta(minutes=30),
                        min(
                            submitted + timedelta(hours=20),
                            anchor - timedelta(hours=1) if key in fresh else review_until,
                        ),
                    )
                join_request = JoinRequest(
                    user_id=user.id,
                    target=JoinRequestTargetEnum.project,
                    organization_id=project.organization_id,
                    project_id=project.id,
                    message=(
                        MESSAGES.get(key, "Хочу долучитися!")
                        if status == JoinRequestStatusEnum.pending
                        else None
                    ),
                    status=status,
                    reviewed_by=self.users[reviewer].id if reviewed else None,
                    reviewed_at=reviewed,
                    created_at=submitted,
                    updated_at=reviewed or submitted,
                )
                self.session.add(join_request)
                if key in ignored:
                    self.session.add(
                        OrganizationIgnoredUser(
                            organization_id=organization.id,
                            user_id=user.id,
                            ignored_by=self.users[reviewer].id,
                            created_at=reviewed,
                        )
                    )
                await self.session.flush()

                payload: NotificationPayload = {
                    "organization_id": organization.id,
                    "project_id": project.id,
                    "join_request_id": join_request.id,
                }
                for organizer_id in organizer_ids:
                    self.notify(
                        organizer_id,
                        NotificationTypeEnum.join_request_received,
                        "Нова заявка на проєкт",
                        f"На проєкт «{project.title}» надійшла нова заявка.",
                        submitted,
                        payload,
                        organization=organization,
                    )
                if reviewed is None:
                    continue
                subject = f"вашу заявку на проєкт «{project.title}»"
                if status == JoinRequestStatusEnum.accepted:
                    type_, title = NotificationTypeEnum.join_request_accepted, "Заявку прийнято"
                    message = f"Організація «{organization.name}» прийняла {subject}."
                else:
                    type_, title = NotificationTypeEnum.join_request_rejected, "Заявку відхилено"
                    message = f"Організація «{organization.name}» відхилила {subject}."
                self.notify(user.id, type_, title, message, reviewed, payload)

    async def attendances(
        self,
        project: Project,
        organizer: str,
        hours: dict[str, str],
        reviews: dict[str, tuple[int, int]],
        unconfirmed: tuple[str, ...] = (),
    ) -> None:
        """Підтверджена наступного дня після події участь і взаємні відгуки.

        reviews — оцінки волонтера про проєкт і організатора про волонтера. unconfirmed —
        прийняті учасники, яким години ще не нараховано: їх нараховують просто на демо.
        """
        await self.requests(project, organizer, accepted=tuple(hours) + unconfirmed)
        organization = self.organizations[project.organization_id]
        day_after = self.clock.day_of(project.ends_at) + timedelta(days=1)
        confirmed = self.clock.between(
            f"{project.title}/confirmed",
            self.clock.on(day_after, "10:00"),
            self.clock.on(day_after, "20:00"),
        )
        payload: NotificationPayload = {
            "organization_id": organization.id,
            "project_id": project.id,
        }
        organizer_id = self.users[organizer].id
        credited: list[User] = []
        for key, value in hours.items():
            user = self.users[key]
            amount = Decimal(value)
            attendance = Attendance(
                project_id=project.id,
                user_id=user.id,
                hours=amount,
                confirmed_by=organizer_id,
                confirmed_at=confirmed,
                updated_at=confirmed,
            )
            self.session.add(attendance)
            await self.session.flush()

            if amount == 0:
                title = "Участь підтверджено"
                message = (
                    f"Організація позначила, що вас не було на проєкті «{project.title}»: "
                    "години не нараховано."
                )
            else:
                title = "Години нараховано"
                message = (
                    f"Організація підтвердила вашу участь у проєкті «{project.title}»: "
                    f"{_format_hours(amount)} год."
                )
            self.notify(
                user.id, NotificationTypeEnum.hours_credited, title, message, confirmed, payload
            )
            before = level_for_hours(self.hours[user.id])
            self.hours[user.id] += amount
            after = level_for_hours(self.hours[user.id])
            if after != before and meets_level(after, before):
                self.notify(
                    user.id,
                    NotificationTypeEnum.level_up,
                    "Новий рівень досвіду",
                    f"Вітаємо! Ваш рівень досвіду тепер «{LEVEL_LABELS[after]}».",
                    confirmed,
                )
            if amount > 0:
                credited.append(user)
                self.notify(
                    user.id,
                    NotificationTypeEnum.review_available,
                    "Можна залишити відгук",
                    f"Поділіться враженнями про проєкт «{project.title}» — тепер можна "
                    "залишити відгук.",
                    confirmed,
                    payload,
                )

            if key not in reviews:
                continue
            about_project, about_volunteer = reviews[key]
            rng_key = f"{project.title}/{key}"
            self.session.add_all(
                [
                    Feedback(
                        attendance_id=attendance.id,
                        target=FeedbackTargetEnum.project,
                        author_id=user.id,
                        rating=about_project,
                        comment=self.comment("project", about_project),
                        created_at=self._before_anchor(
                            f"{rng_key}/review",
                            confirmed + timedelta(days=1),
                            confirmed + timedelta(days=3),
                        ),
                    ),
                    Feedback(
                        attendance_id=attendance.id,
                        target=FeedbackTargetEnum.volunteer,
                        author_id=organizer_id,
                        rating=about_volunteer,
                        comment=self.comment("volunteer", about_volunteer),
                        created_at=self._before_anchor(
                            f"{rng_key}/organizer-review",
                            confirmed + timedelta(hours=1),
                            confirmed + timedelta(hours=6),
                        ),
                    ),
                ]
            )

        # Організаторам, крім того, хто підтвердив: одне сповіщення на пакет, як у застосунку
        for member_id in await self._member_ids(organization, OrgPermissionEnum.leave_reviews):
            if member_id == organizer_id:
                continue
            others = [volunteer for volunteer in credited if volunteer.id != member_id]
            if len(others) == 1:
                name = f"{others[0].first_name or ''} {others[0].last_name}".strip()
                title = "Можна залишити відгук про волонтера"
                message = (
                    f"Участь волонтера {name} у проєкті «{project.title}» підтверджено — "
                    "можна залишити відгук."
                )
            elif others:
                title = "Можна залишити відгуки про волонтерів"
                message = (
                    f"Підтверджено участь волонтерів у проєкті «{project.title}»: "
                    f"{len(others)}. Можна залишити відгуки."
                )
            else:
                continue
            self.notify(
                member_id,
                NotificationTypeEnum.volunteer_review_available,
                title,
                message,
                confirmed,
                payload,
                organization=organization,
            )
        await self.session.flush()

    async def membership_requests(
        self,
        organization: Organization,
        reviewer: str,
        *,
        accepted: tuple[str, ...] = (),
        pending: tuple[str, ...] = (),
    ) -> None:
        """Заявки на вступ до організації.

        accepted — учасники, яких прийняли заявкою: рішення збігається з датою їхнього вступу
        (учасником їх уже додала organization()), а подано заявку напередодні. pending — свіжі
        заявки з супровідними листами (останні дві доби), сповіщення про них непрочитані.
        """
        anchor = self.clock.anchor
        joined = {
            member.user_id: member.joined_at
            for member in organization.members
            if member.joined_at is not None
        }
        reviewer_ids = await self._member_ids(organization, OrgPermissionEnum.review_requests)
        for key in accepted + pending:
            user = self.users[key]
            rng_key = f"{organization.name}/{key}"
            if key in accepted:
                reviewed = joined[user.id]
                submitted = self.clock.between(
                    f"{rng_key}/submitted", reviewed - timedelta(hours=26), reviewed
                )
                status = JoinRequestStatusEnum.accepted
            else:
                registered = None if user in self.claimed.values() else user.created_at
                since = max(anchor - UNREAD_FOR, registered or anchor - UNREAD_FOR)
                submitted = self.clock.between(
                    f"{rng_key}/submitted", since, anchor - timedelta(hours=1)
                )
                reviewed = None
                status = JoinRequestStatusEnum.pending
            join_request = JoinRequest(
                user_id=user.id,
                target=JoinRequestTargetEnum.organization,
                organization_id=organization.id,
                message=MESSAGES.get(key),
                status=status,
                reviewed_by=self.users[reviewer].id if reviewed else None,
                reviewed_at=reviewed,
                created_at=submitted,
                updated_at=reviewed or submitted,
            )
            self.session.add(join_request)
            await self.session.flush()

            payload: NotificationPayload = {
                "organization_id": organization.id,
                "join_request_id": join_request.id,
            }
            for reviewer_id in reviewer_ids:
                # Ті, хто розглядав заявки до вступу цього волонтера, і не він сам
                if reviewer_id == user.id or joined.get(reviewer_id, submitted) > submitted:
                    continue
                self.notify(
                    reviewer_id,
                    NotificationTypeEnum.join_request_received,
                    "Нова заявка на вступ",
                    f"До організації «{organization.name}» надійшла нова заявка на вступ.",
                    submitted,
                    payload,
                    organization=organization,
                )
            if reviewed is not None:
                self.notify(
                    user.id,
                    NotificationTypeEnum.join_request_accepted,
                    "Заявку прийнято",
                    f"Організація «{organization.name}» прийняла вашу заявку на вступ.",
                    reviewed,
                    payload,
                )

    def _before_anchor(self, key: str, lo: datetime, hi: datetime) -> datetime:
        return self.clock.between(key, lo, min(hi, self.clock.anchor - timedelta(hours=1)))


async def seed(
    session: AsyncSession,
    *,
    at: datetime | None = None,
    claims: Iterable[tuple[str, str]] = (),
) -> SeedResult | None:
    """Додає демо-дані в сесію й робить flush; commit — за тим, хто викликав.

    at — момент показу, від якого рахуються дати (за замовчуванням — зараз); claims — пари
    (роль, пошта) з --as. Повертає None, якщо демо-дані вже є.
    """
    if await _already_seeded(session):
        return None
    claims = list(claims)
    claimed = await _claimed_users(session, claims)
    cities = await _cities(session, {spec.city for spec in USERS})
    anchor = (at or datetime.now(UTC)).astimezone(UTC).replace(microsecond=0)
    c = Clock(anchor)
    s = _Seeder(session, cities, c, claimed)
    await s.users_()

    eco = await s.organization(
        "olena",
        name="Зелений Київ",
        slug="zelenyi-kyiv",
        city="Київ",
        code=DEMO_CODES[0],
        phone="+380440000001",
        description="Громадська організація: толоки, висадка дерев і сортування відходів.",
        created=c.ago(105, "20:14"),
        reviewed=c.ago(104, "11:42"),
        avatar=OrgAvatarEnum.leaf,
        custom_roles=(("Координатор", COORDINATOR_RIGHTS, c.ago(62, "21:30")),),
        members=(
            ("maksym", OrgMemberRoleEnum.admin, c.ago(100, "18:05")),
            ("viktoriia", "Координатор", c.ago(60, "19:10")),
            ("roman", OrgMemberRoleEnum.member, c.ago(30, "12:25")),
        ),
    )
    paws = await s.organization(
        "andriy",
        name="Лапа допомоги",
        slug="lapa-dopomohy",
        city="Львів",
        code=DEMO_CODES[1],
        phone="+380320000002",
        description="Притулок для собак і котів: вигул, догляд, прилаштування.",
        created=c.ago(108, "09:12"),
        reviewed=c.ago(106, "15:27"),
        avatar=OrgAvatarEnum.paw,
    )
    edu = await s.organization(
        "iryna",
        name="Освітній десант",
        slug="osvitnii-desant",
        city="Харків",
        code=DEMO_CODES[2],
        phone="+380570000003",
        description="Безоплатні заняття для школярів, зокрема дітей ВПО.",
        created=c.ago(100, "21:48"),
        reviewed=c.ago(99, "10:16"),
        avatar=OrgAvatarEnum.book,
        # Олена допомагає й тут: у меню вона бачить і організацію, де вона не власниця
        members=(("olena", OrgMemberRoleEnum.member, c.ago(40, "20:02")),),
    )
    # Подана напередодні показу й чекає на перевірку: черга адміністратора
    await s.organization(
        "taras",
        name="Добрі сусіди",
        slug="dobri-susidy",
        city="Дніпро",
        code=DEMO_CODES[3],
        phone="+380560000004",
        description="Допомога літнім людям: продукти, ліки, супровід.",
        created=c.ago(1, "21:37"),
        avatar=OrgAvatarEnum.heart,
    )
    # Друга організація Олени, ще на перевірці: у меню її видно, а проєктів у ній не додати
    await s.organization(
        "olena",
        name="Зелені двори",
        slug="zeleni-dvory",
        city="Київ",
        code=DEMO_CODES[4],
        phone="+380440000005",
        description="Озеленюємо двори й шкільні подвір'я Києва разом із мешканцями.",
        created=c.ago(1, "19:05"),
        avatar=OrgAvatarEnum.home,
    )

    # Зелений Київ
    park_starts = c.next(SATURDAY, "10:00", at_least=2)
    park = await s.project(
        eco,
        title="Толока в Голосіївському парку",
        description="Прибираємо стежки й галявини. Рукавички й мішки видамо на місці.",
        starts=park_starts,
        duration=timedelta(hours=4),
        created=c.ago(9, "21:14"),
        published=c.ago(8, "11:42"),
        city="Київ",
        address="Голосіївський парк, головний вхід",
        capacity=20,
        categories=(ProjectCategoryEnum.ecology,),
        tags=("толока", "парк"),
    )
    sorting = await s.project(
        eco,
        title="Сортування вторсировини на екостанції",
        description="Сортуємо пластик і папір, розповідаємо відвідувачам про переробку.",
        starts=c.next(WEDNESDAY, "17:30", at_least=5),
        duration=timedelta(hours=3),
        created=c.ago(6, "14:03"),
        published=c.ago(6, "14:20"),
        city="Київ",
        address="вул. Велика Васильківська, 100",
        capacity=8,
        hours="3",
        categories=(ProjectCategoryEnum.ecology,),
        tags=("сортування",),
    )
    trees_starts = c.last(SATURDAY, "10:00", at_least=18)
    trees = await s.project(
        eco,
        title="Висадка дерев на Трухановому острові",
        description="Садимо 200 саджанців дуба разом із міським лісгоспом.",
        starts=trees_starts,
        duration=timedelta(hours=4),
        created=c.before(trees_starts, 16, "20:40"),
        published=c.before(trees_starts, 14, "10:15"),
        status=ProjectStatusEnum.completed,
        city="Київ",
        address="Труханів острів, пляж Гідропарк",
        capacity=30,
        categories=(ProjectCategoryEnum.ecology, ProjectCategoryEnum.rebuild),
        tags=("дерева", "толока"),
    )
    # Подія минула, а участь ще не підтверджена: на ній показують нарахування годин
    shore_starts = c.last(SUNDAY, "10:00", at_least=1)
    shore = await s.project(
        eco,
        title="Прибирання берега Дніпра",
        description="Збираємо сміття вздовж набережної від мосту Патона до Русанівки.",
        starts=shore_starts,
        duration=timedelta(hours=3, minutes=30),
        created=c.before(shore_starts, 12, "19:05"),
        published=c.before(shore_starts, 11, "09:40"),
        city="Київ",
        address="Дніпровська набережна, біля мосту Патона",
        capacity=12,
        hours="3.5",
        categories=(ProjectCategoryEnum.ecology,),
        tags=("толока", "дніпро"),
    )
    await s.project(
        eco,
        title="Екоквест для школярів",
        description="Чернетка: маршрут і завдання ще погоджуємо.",
        starts=c.next(SATURDAY, "11:00", at_least=25),
        duration=timedelta(hours=4),
        created=c.ago(2, "23:12"),
        published=None,
        status=ProjectStatusEnum.draft,
        categories=(ProjectCategoryEnum.ecology, ProjectCategoryEnum.children),
    )

    # Лапа допомоги
    dogs = await s.project(
        paws,
        title="Вигул собак у притулку",
        description="Гуляємо з собаками, які чекають на нових господарів. Підходить і підліткам.",
        starts=c.next(SUNDAY, "11:00", at_least=3),
        duration=timedelta(hours=3),
        created=c.ago(10, "10:31"),
        published=c.ago(10, "10:45"),
        city="Львів",
        address="вул. Промислова, 42",
        capacity=10,
        hours="3",
        categories=(ProjectCategoryEnum.animals,),
        tags=("притулок", "собаки"),
    )
    fair_starts = c.last(SATURDAY, "12:00", at_least=25)
    fair = await s.project(
        paws,
        title="Ярмарок прилаштування тварин",
        description="Знайомимо відвідувачів із тваринами й допомагаємо оформити документи.",
        starts=fair_starts,
        duration=timedelta(hours=6),
        created=c.before(fair_starts, 21, "16:10"),
        published=c.before(fair_starts, 20, "12:30"),
        city="Львів",
        address="площа Ринок",
        capacity=15,
        hours="6",
        categories=(ProjectCategoryEnum.animals,),
        tags=("прилаштування",),
    )
    await s.project(
        paws,
        title="Збір кормів у торговому центрі",
        description="Збираємо корми й ліки для притулку на вході до ТЦ.",
        starts=c.next(SATURDAY, "10:00", at_least=6),
        duration=timedelta(hours=6),
        created=c.ago(12, "17:55"),
        published=c.ago(12, "18:02"),
        status=ProjectStatusEnum.cancelled,
        city="Львів",
        address="ТЦ «Форум Львів»",
        categories=(ProjectCategoryEnum.animals, ProjectCategoryEnum.fundraising),
        cancelled=c.ago(1, "12:47"),
        cancel_reason="ТЦ не погодив акцію на цю дату, перенесемо пізніше.",
    )

    # Освітній десант
    await s.project(
        edu,
        title="Онлайн-репетиторство з математики для 9 класу",
        description="Готуємо школярів до НМТ: заняття в Zoom двічі на тиждень.",
        starts=c.next(TUESDAY, "18:30", at_least=4),
        duration=timedelta(hours=2),
        created=c.ago(7, "22:40"),
        published=c.ago(7, "22:55"),
        online=True,
        hours="2",
        categories=(ProjectCategoryEnum.education, ProjectCategoryEnum.idp),
        tags=("математика", "онлайн"),
        level=ExperienceLevelEnum.interested,
    )
    night = await s.project(
        edu,
        title="Нічне чергування на гарячій лінії",
        description="Відповідаємо на дзвінки батьків про евакуацію шкіл. Лише для повнолітніх.",
        starts=c.next(FRIDAY, "22:00", at_least=6),
        duration=timedelta(hours=8),
        created=c.ago(5, "13:10"),
        published=c.ago(4, "09:00"),
        online=True,
        hours="8",
        capacity=6,
        categories=(ProjectCategoryEnum.idp, ProjectCategoryEnum.social),
        tags=("гаряча_лінія",),
        adult_only=True,
    )
    camp_starts = c.last(MONDAY, "09:00", at_least=63)
    camp = await s.project(
        edu,
        title="Літній табір для дітей ВПО",
        description="Десять днів занять, ігор і екскурсій для дітей переселенців.",
        starts=camp_starts,
        duration=timedelta(days=9, hours=9),
        created=c.before(camp_starts, 27, "20:20"),
        published=c.before(camp_starts, 25, "10:00"),
        status=ProjectStatusEnum.completed,
        city="Харків",
        address="вул. Сумська, 35",
        capacity=10,
        hours="80",
        categories=(ProjectCategoryEnum.children, ProjectCategoryEnum.idp),
        tags=("табір",),
    )

    # Заявки на майбутні й щойно минулі події. На толоці — усі вкладки заявок: на розгляді
    # (усі дорослі з рівнем «Новачок», тож будь-кого можна прийняти просто на демо),
    # прийняті, відхилені й Артем в ігнорі
    await s.requests(
        park,
        "olena",
        accepted=("dmytro", "yuliia"),
        rejected=("oleksii",),
        ignored=("artem",),
        pending=("bohdan", "ivan", "pavlo"),
    )
    await s.requests(sorting, "olena", accepted=("dmytro",), pending=("yuliia",))
    await s.requests(dogs, "andriy", accepted=("ivan",), pending=("kateryna",))
    # Особисте непрочитане сповіщення Олени: дзвіночок волонтера відмінний від кабінетного
    await s.requests(night, "iryna", accepted=("olena",), fresh=("olena",))

    # Склад «Зелений Київ»: Вікторію й Романа прийняли заявками на вступ (вкладка
    # розглянутих), Софія й Наталія чекають на розгляд — у них уже є години й відгуки
    # інших організацій, тож їхні картки волонтера заповнені
    await s.membership_requests(
        eco, "olena", accepted=("viktoriia", "roman"), pending=("sofiia", "nataliia")
    )
    await s.requests(shore, "maksym", accepted=("sofiia", "yuliia", "nataliia"))

    # Участь — від давнішої події до новішої, щоб сповіщення про рівень ішли за порядком годин.
    # Наталія — 160 годин (рівень «Аматор»), Софія — 90 разом з іншими проєктами («Зацікавлений»)
    await s.attendances(
        camp,
        "iryna",
        {"nataliia": "160", "sofiia": "80", "oleksii": "40"},
        {"nataliia": (5, 5), "sofiia": (5, 5)},
    )
    await s.attendances(
        fair,
        "andriy",
        {"sofiia": "6", "bohdan": "5"},
        {"sofiia": (5, 4), "bohdan": (4, 4)},
    )
    # Богдана прийняли, а години ще не нараховано: на демо Олена нараховує їх і пише відгук
    await s.attendances(
        trees,
        "olena",
        {"sofiia": "4", "dmytro": "4", "yuliia": "0"},
        {"sofiia": (5, 5), "dmytro": (4, 5)},
        unconfirmed=("bohdan",),
    )
    return SeedResult(
        anchor=anchor,
        claimed={role: user.email for role, user in claimed.items()},
        granted_admin=s.granted_admin,
    )


async def remove(session: AsyncSession) -> Removed:
    """Прибирає все, що додав seed: демо-акаунти, демо-організації й усе, що від них залежить.

    Справжні акаунти з --as лишаються, без демо-членства, заявок, участі й сповіщень про
    демо-організації; права адміністратора платформи, отримані через --as, теж лишаються.
    Решту даних БД не чіпає. Як і seed, commit робить той, хто викликав.
    """
    user_ids = list(await session.scalars(select(User.id).where(User.email.in_(DEMO_EMAILS))))
    organization_ids = list(
        await session.scalars(
            select(Organization.id).where(
                or_(Organization.edrpou.in_(DEMO_CODES), Organization.created_by.in_(user_ids))
            )
        )
    )
    projects = (
        await session.execute(
            select(Project.id, Project.cover_key).where(
                Project.organization_id.in_(organization_ids)
            )
        )
    ).all()
    project_ids = [project_id for project_id, _ in projects]

    # Сповіщення про демо-організації, зокрема справжнім акаунтам; payload — jsonb з числами
    await session.execute(
        delete(Notification).where(
            or_(
                Notification.audience_organization_id.in_(organization_ids),
                Notification.payload["organization_id"].astext.in_(
                    [str(organization_id) for organization_id in organization_ids]
                ),
            )
        )
    )
    # «Новий рівень» payload не має: його seed створює в момент підтвердження демо-участі
    await session.execute(
        delete(Notification).where(
            Notification.type == NotificationTypeEnum.level_up,
            tuple_(Notification.user_id, Notification.created_at).in_(
                select(Attendance.user_id, Attendance.confirmed_at).where(
                    Attendance.project_id.in_(project_ids)
                )
            ),
        )
    )
    await session.execute(
        delete(AdminAction).where(AdminAction.organization_id.in_(organization_ids))
    )
    # Залежні записи першими: зовнішні ключі на проєкт, організацію й користувача без каскаду
    attendance_ids = select(Attendance.id).where(Attendance.project_id.in_(project_ids))
    await session.execute(delete(Feedback).where(Feedback.attendance_id.in_(attendance_ids)))
    await session.execute(delete(Attendance).where(Attendance.project_id.in_(project_ids)))
    await session.execute(
        delete(JoinRequest).where(
            or_(
                JoinRequest.organization_id.in_(organization_ids),
                JoinRequest.user_id.in_(user_ids),
            )
        )
    )
    await session.execute(delete(Project).where(Project.id.in_(project_ids)))
    await session.execute(
        delete(OrganizationIgnoredUser).where(
            OrganizationIgnoredUser.organization_id.in_(organization_ids)
        )
    )
    await session.execute(
        delete(OrganizationMember).where(
            or_(
                OrganizationMember.organization_id.in_(organization_ids),
                OrganizationMember.user_id.in_(user_ids),
            )
        )
    )
    await session.execute(
        delete(OrganizationRole).where(OrganizationRole.organization_id.in_(organization_ids))
    )
    await session.execute(delete(Organization).where(Organization.id.in_(organization_ids)))
    # Демо-адміністратор міг розглядати справжні заявки, якщо ним входили dev-входом
    await session.execute(
        update(Organization).where(Organization.reviewed_by.in_(user_ids)).values(reviewed_by=None)
    )
    await session.execute(
        update(JoinRequest).where(JoinRequest.reviewed_by.in_(user_ids)).values(reviewed_by=None)
    )
    await session.execute(delete(User).where(User.id.in_(user_ids)))
    return Removed(
        users=len(user_ids),
        organizations=len(organization_ids),
        projects=len(project_ids),
        cover_keys=[key for _, key in projects if key],
    )


def _parse_anchor(value: str) -> datetime:
    try:
        moment = datetime.fromisoformat(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError(
            f"«{value}» — не дата й час; приклад: 2026-12-14 11:00"
        ) from error
    # Без часового поясу — київський час, як у розкладі показу
    return moment if moment.tzinfo else moment.replace(tzinfo=EVENT_TIMEZONE)


def _parse_claim(value: str) -> tuple[str, str]:
    role, separator, email = value.partition("=")
    if not separator or not email.strip():
        raise argparse.ArgumentTypeError(f"«{value}» — очікується РОЛЬ=ПОШТА")
    if role not in USER_KEYS:
        raise argparse.ArgumentTypeError(f"немає ролі «{role}»; ролі: {', '.join(USER_KEYS)}")
    return role, email.strip()


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="python -m scripts.seed_demo",
        description="Демо-дані для показу MVP. Опис ролей — у backend/README.md, «Демо-дані».",
    )
    parser.add_argument(
        "--at",
        type=_parse_anchor,
        help='момент показу за київським часом, напр. "2026-12-14 11:00": дати рахуються '
        "від нього; за замовчуванням — від моменту запуску",
    )
    parser.add_argument(
        "--as",
        dest="claims",
        action="append",
        default=[],
        type=_parse_claim,
        metavar="РОЛЬ=ПОШТА",
        help="віддати роль із сюжету справжньому зареєстрованому акаунту, напр. "
        "olena=name@gmail.com; можна кілька разів",
    )
    parser.add_argument(
        "--remove",
        action="store_true",
        help="прибрати демо-дані й нічого не додавати",
    )
    parser.add_argument(
        "--server",
        action="store_true",
        help="дозволити засів без DEV_LOGIN, тобто на сервері: демо-дані стануть публічними",
    )
    args = parser.parse_args(argv)
    if args.remove and (args.at or args.claims):
        parser.error("--remove лише прибирає: --at і --as передайте наступним запуском")
    return args


def refusal(args: argparse.Namespace, *, dev_login: bool) -> str | None:
    """Чому засів не можна запускати з такими параметрами, або None."""
    if args.remove or dev_login or args.server:
        return None
    return (
        "DEV_LOGIN вимкнено, тож це, схоже, сервер: демо-організації й проєкти з'являться в "
        "публічному каталозі й статистиці. Якщо так і треба, додайте --server."
    )


async def run(args: argparse.Namespace) -> int:
    if args.remove:
        async with DbSessionLocal() as session:
            removed = await remove(session)
            await session.commit()
        for key in removed.cover_keys:
            await storage.delete(key)
        print(
            f"Прибрано демо-дані: користувачів — {removed.users}, організацій — "
            f"{removed.organizations}, проєктів — {removed.projects}"
        )
        return 0

    if reason := refusal(args, dev_login=settings.dev_login):
        print(reason, file=sys.stderr)
        return 1
    async with DbSessionLocal() as session:
        try:
            result = await seed(session, at=args.at, claims=args.claims)
        except SeedError as error:
            print(error, file=sys.stderr)
            return 1
        if result is None:
            print("Демо-дані вже є: нічого не змінено. Щоб засіяти заново, спершу --remove")
            return 0
        await session.commit()

    anchor = result.anchor.astimezone(EVENT_TIMEZONE).strftime("%Y-%m-%d %H:%M")
    print(f"Демо-дані додано. Дати рахуються від {anchor} за Києвом")
    for role, email in result.claimed.items():
        print(f"  роль «{role}» — {email}")
    for email in result.granted_admin:
        print(f"  {email} тепер адміністратор платформи: --remove цих прав не забирає")
    if "admin" not in result.claimed:
        print(f"  адміністратор платформи — {ADMIN_EMAIL}")
    if not settings.dev_login and len(result.claimed) < len(USERS) - len(UNCLAIMABLE):
        print("  без DEV_LOGIN демо-акаунтами не увійти: ролі без --as видно лише збоку")
    return 0


def main() -> None:
    sys.exit(asyncio.run(run(parse_args())))


if __name__ == "__main__":
    main()
