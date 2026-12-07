"""Демо-дані для показу MVP (SCRUM-188): організації, проєкти, заявки, години й відгуки.

Додає користувачів, три схвалені організації й одну на перевірці, проєкти в усіх станах
(опубліковані, чернетка, скасований, завершені з годинами й відгуками, а також минулий, де
участь ще не підтвердили — для показу нарахування годин), заявки з різними статусами.
Міста вже є в БД: їх заливає міграція.

Скрипт ідемпотентний: якщо демо-адміністратор уже є, нічого не змінює. Дати рахуються від
моменту запуску, тож «майбутні» проєкти справді в майбутньому.

    docker compose exec api uv run python -m scripts.seed_demo       # локально
    docker compose exec api python -m scripts.seed_demo              # на сервері

Демо-користувачі не мають Google-акаунта: увійти ними можна лише dev-входом (DEV_LOGIN)
за поштою, наприклад demo.admin@example.com.
"""

import asyncio
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import DbSessionLocal
from app.models import (
    Attendance,
    City,
    ExperienceLevelEnum,
    Feedback,
    FeedbackTargetEnum,
    GenderEnum,
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    NotificationTypeEnum,
    Organization,
    OrganizationMember,
    OrgMemberRoleEnum,
    OrgStatusEnum,
    Project,
    ProjectCategoryEnum,
    ProjectStatusEnum,
    RoleEnum,
    User,
)
from app.notifications import create_notification
from app.schemas.organizations import _edrpou_check_digit
from app.services.organizations import add_default_roles

ADMIN_EMAIL = "demo.admin@example.com"
MINOR_AGE = 16


@dataclass(frozen=True)
class DemoUser:
    key: str
    first_name: str
    last_name: str
    gender: GenderEnum
    # None — неповнолітня: їй MINOR_AGE років на момент запуску, хоч би коли його запускали
    birth_date: date | None
    city: str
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
        admin=True,
    ),
    DemoUser(
        "olena",
        "Олена",
        "Коваль",
        GenderEnum.female,
        date(1988, 6, 14),
        "Київ",
        "Координую екологічні толоки з 2019 року.",
    ),
    DemoUser("maksym", "Максим", "Ткаченко", GenderEnum.male, date(1995, 1, 23), "Київ"),
    DemoUser(
        "andriy",
        "Андрій",
        "Мельник",
        GenderEnum.male,
        date(1985, 11, 3),
        "Львів",
        "Ветеринар, засновник притулку.",
    ),
    DemoUser(
        "iryna",
        "Ірина",
        "Бондар",
        GenderEnum.female,
        date(1990, 9, 30),
        "Харків",
        "Вчителька математики.",
    ),
    DemoUser("taras", "Тарас", "Шевчук", GenderEnum.male, date(1983, 3, 9), "Дніпро"),
    DemoUser(
        "sofiia",
        "Софія",
        "Лисенко",
        GenderEnum.female,
        date(2001, 5, 17),
        "Київ",
        "Люблю природу й дітей.",
    ),
    DemoUser("dmytro", "Дмитро", "Савченко", GenderEnum.male, date(1999, 12, 1), "Київ"),
    DemoUser(
        "kateryna",
        "Катерина",
        "Іваненко",
        GenderEnum.female,
        None,
        "Львів",
        "Навчаюся в 10 класі, люблю тварин.",
    ),
    DemoUser("bohdan", "Богдан", "Кравченко", GenderEnum.male, date(1997, 7, 7), "Львів"),
    DemoUser("yuliia", "Юлія", "Олійник", GenderEnum.female, date(2003, 10, 20), "Київ"),
    DemoUser("oleksii", "Олексій", "Руденко", GenderEnum.male, date(1994, 8, 8), "Харків"),
    DemoUser(
        "nataliia",
        "Наталія",
        "Гончаренко",
        GenderEnum.female,
        date(1979, 1, 5),
        "Харків",
        "Педагогиня, вожата дитячих таборів.",
    ),
    DemoUser("ivan", "Іван", "Петренко", GenderEnum.male, date(2000, 4, 25), "Львів"),
)


def demo_email(key: str) -> str:
    return ADMIN_EMAIL if key == "admin" else f"demo.{key}@example.com"


def edrpou(prefix: str) -> str:
    """Код ЄДРПОУ з prefix (7 цифр) і правильною контрольною цифрою: її перевіряє форма."""
    for digit in range(10):
        code = f"{prefix}{digit}"
        if _edrpou_check_digit(code) == digit:
            return code
    raise ValueError(f"Немає контрольної цифри для {prefix}")


def minor_birth_date(today: date) -> date:
    """Дата народження того, кому сьогодні MINOR_AGE років і ще кілька місяців."""
    # День не більший за 28: 29 лютого може не бути в році народження
    birthday = today.replace(year=today.year - MINOR_AGE, day=min(today.day, 28))
    return birthday - timedelta(days=90)


async def _cities(session: AsyncSession, names: set[str]) -> dict[str, int]:
    rows = await session.execute(select(City.name, City.id).where(City.name.in_(names)))
    found = {name: city_id for name, city_id in rows}
    missing = names - found.keys()
    if missing:
        raise RuntimeError(f"Немає міст {sorted(missing)}: спершу застосуйте міграції")
    return found


class _Seeder:
    def __init__(self, session: AsyncSession, cities: dict[str, int], now: datetime) -> None:
        self.session = session
        self.cities = cities
        self.now = now
        self.users: dict[str, User] = {}

    def _at(self, days: float, hour: int = 10) -> datetime:
        """Дата через days днів (у минулому — від'ємні) о hour годині за UTC."""
        day = (self.now + timedelta(days=days)).replace(minute=0, second=0, microsecond=0)
        return day.replace(hour=hour)

    async def users_(self) -> None:
        today = self.now.date()
        for n, spec in enumerate(USERS, start=1):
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
                profile_completed_at=self.now,
            )
            self.session.add(user)
            self.users[spec.key] = user
        await self.session.flush()

    async def organization(
        self,
        owner: str,
        *,
        name: str,
        city: str,
        code: str,
        description: str,
        status: OrgStatusEnum = OrgStatusEnum.approved,
        admins: tuple[str, ...] = (),
    ) -> Organization:
        organization = Organization(
            name=name,
            email=f"{code}@example.com",
            phone="+380441234567",
            city_id=self.cities[city],
            description=description,
            edrpou=edrpou(code),
            website="https://example.com",
            status=status,
            created_by=self.users[owner].id,
        )
        if status == OrgStatusEnum.approved:
            organization.reviewed_by = self.users["admin"].id
            organization.reviewed_at = self._at(-40)
        roles = add_default_roles(organization)
        organization.members.append(
            OrganizationMember(user_id=self.users[owner].id, role=roles[OrgMemberRoleEnum.owner])
        )
        for key in admins:
            organization.members.append(
                OrganizationMember(user_id=self.users[key].id, role=roles[OrgMemberRoleEnum.admin])
            )
        self.session.add(organization)
        await self.session.flush()
        return organization

    async def project(
        self,
        organization: Organization,
        *,
        title: str,
        description: str,
        starts_in_days: float,
        duration: timedelta = timedelta(hours=4),
        status: ProjectStatusEnum = ProjectStatusEnum.published,
        city: str | None = None,
        address: str | None = None,
        capacity: int = 15,
        hours: str = "4",
        categories: tuple[ProjectCategoryEnum, ...] = (ProjectCategoryEnum.other,),
        tags: tuple[str, ...] = (),
        adult_only: bool = False,
        level: ExperienceLevelEnum = ExperienceLevelEnum.novice,
        cancel_reason: str | None = None,
    ) -> Project:
        starts_at = self._at(starts_in_days)
        published = status != ProjectStatusEnum.draft
        project = Project(
            organization_id=organization.id,
            title=title,
            description=description,
            starts_at=starts_at,
            ends_at=starts_at + duration,
            is_online=city is None,
            city_id=self.cities[city] if city else None,
            address=address,
            capacity=capacity,
            volunteer_hours=Decimal(hours),
            is_adult_only=adult_only,
            experience_level=level,
            categories=[c.value for c in categories],
            tags=list(tags),
            status=status,
            published_at=min(starts_at, self.now) - timedelta(days=7) if published else None,
            cancel_reason=cancel_reason,
            cancelled_at=self.now - timedelta(days=1) if cancel_reason else None,
        )
        self.session.add(project)
        await self.session.flush()
        return project

    async def requests(
        self,
        project: Project,
        reviewer: str,
        **by_status: tuple[str, ...],
    ) -> None:
        """Заявки на проєкт: by_status — ключі користувачів за статусом заявки."""
        for status_name, keys in by_status.items():
            status = JoinRequestStatusEnum(status_name)
            reviewed = status in (JoinRequestStatusEnum.accepted, JoinRequestStatusEnum.rejected)
            for key in keys:
                self.session.add(
                    JoinRequest(
                        user_id=self.users[key].id,
                        target=JoinRequestTargetEnum.project,
                        organization_id=project.organization_id,
                        project_id=project.id,
                        message="Хочу долучитися!" if status_name == "pending" else None,
                        status=status,
                        reviewed_by=self.users[reviewer].id if reviewed else None,
                        reviewed_at=self.now - timedelta(days=1) if reviewed else None,
                    )
                )
        await self.session.flush()

    async def attendances(
        self,
        project: Project,
        organizer: str,
        hours: dict[str, str],
        reviews: dict[str, tuple[int, int]],
    ) -> None:
        """Підтверджена участь і взаємні відгуки (волонтер про проєкт, організатор про нього)."""
        await self.requests(project, organizer, accepted=tuple(hours))
        for key, value in hours.items():
            attendance = Attendance(
                project_id=project.id,
                user_id=self.users[key].id,
                hours=Decimal(value),
                confirmed_by=self.users[organizer].id,
            )
            self.session.add(attendance)
            await self.session.flush()
            if key not in reviews:
                continue
            about_project, about_volunteer = reviews[key]
            self.session.add_all(
                [
                    Feedback(
                        attendance_id=attendance.id,
                        target=FeedbackTargetEnum.project,
                        author_id=self.users[key].id,
                        rating=about_project,
                        comment="Чудова організація, приємна команда.",
                    ),
                    Feedback(
                        attendance_id=attendance.id,
                        target=FeedbackTargetEnum.volunteer,
                        author_id=self.users[organizer].id,
                        rating=about_volunteer,
                        comment="Відповідальна людина, прийшла вчасно.",
                    ),
                ]
            )
        await self.session.flush()


async def seed(session: AsyncSession, now: datetime | None = None) -> bool:
    """Додає демо-дані в сесію й робить flush; commit — за тим, хто викликав.

    Повертає False, якщо демо-дані вже є.
    """
    if await session.scalar(select(User.id).where(User.email == ADMIN_EMAIL)) is not None:
        return False
    cities = await _cities(session, {spec.city for spec in USERS})
    s = _Seeder(session, cities, now or datetime.now(UTC))
    await s.users_()

    eco = await s.organization(
        "olena",
        name="Зелений Київ",
        city="Київ",
        code="4372119",
        description="Громадська організація: толоки, висадка дерев і сортування відходів.",
        admins=("maksym",),
    )
    paws = await s.organization(
        "andriy",
        name="Лапа допомоги",
        city="Львів",
        code="4410285",
        description="Притулок для собак і котів: вигул, догляд, прилаштування.",
    )
    edu = await s.organization(
        "iryna",
        name="Освітній десант",
        city="Харків",
        code="4398761",
        description="Безоплатні заняття для школярів, зокрема дітей ВПО.",
    )
    # Чекає на перевірку: показує чергу адміністратора
    pending = await s.organization(
        "taras",
        name="Добрі сусіди",
        city="Дніпро",
        code="4423350",
        description="Допомога літнім людям: продукти, ліки, супровід.",
        status=OrgStatusEnum.pending,
    )
    create_notification(
        session,
        s.users["admin"].id,
        NotificationTypeEnum.organization_submitted,
        "Нова заявка організації",
        f"Організація «{pending.name}» чекає на перевірку.",
        payload={"organization_id": pending.id},
    )

    # Зелений Київ
    park = await s.project(
        eco,
        title="Толока в Голосіївському парку",
        description="Прибираємо стежки й галявини. Рукавички й мішки видамо на місці.",
        starts_in_days=5,
        city="Київ",
        address="Голосіївський парк, головний вхід",
        capacity=20,
        categories=(ProjectCategoryEnum.ecology,),
        tags=("толока", "парк"),
    )
    await s.requests(
        park,
        "olena",
        accepted=("dmytro", "yuliia"),
        pending=("bohdan", "ivan"),
        rejected=("oleksii",),
    )
    await s.project(
        eco,
        title="Сортування вторсировини на екостанції",
        description="Сортуємо пластик і папір, розповідаємо відвідувачам про переробку.",
        starts_in_days=12,
        city="Київ",
        address="вул. Велика Васильківська, 100",
        capacity=8,
        hours="3",
        categories=(ProjectCategoryEnum.ecology,),
        tags=("сортування",),
    )
    trees = await s.project(
        eco,
        title="Висадка дерев на Трухановому острові",
        description="Садимо 200 саджанців дуба разом із міським лісгоспом.",
        starts_in_days=-20,
        status=ProjectStatusEnum.completed,
        city="Київ",
        address="Труханів острів, пляж Гідропарк",
        capacity=30,
        categories=(ProjectCategoryEnum.ecology, ProjectCategoryEnum.rebuild),
        tags=("дерева", "толока"),
    )
    await s.attendances(
        trees,
        "olena",
        {"sofiia": "4", "dmytro": "4", "yuliia": "0"},
        {"sofiia": (5, 5), "dmytro": (4, 5)},
    )
    # Подія минула, а участь ще не підтверджена: на ній показують нарахування годин
    shore = await s.project(
        eco,
        title="Прибирання берега Дніпра",
        description="Збираємо сміття вздовж набережної від мосту Патона до Русанівки.",
        starts_in_days=-2,
        city="Київ",
        address="Дніпровська набережна, біля мосту Патона",
        capacity=12,
        hours="3.5",
        categories=(ProjectCategoryEnum.ecology,),
        tags=("толока", "дніпро"),
    )
    await s.requests(shore, "maksym", accepted=("sofiia", "yuliia", "nataliia"))
    await s.project(
        eco,
        title="Екоквест для школярів",
        description="Чернетка: маршрут і завдання ще погоджуємо.",
        starts_in_days=30,
        status=ProjectStatusEnum.draft,
        categories=(ProjectCategoryEnum.ecology, ProjectCategoryEnum.children),
    )

    # Лапа допомоги
    dogs = await s.project(
        paws,
        title="Вигул собак у притулку",
        description="Гуляємо з собаками, які чекають на нових господарів. Підходить і підліткам.",
        starts_in_days=3,
        city="Львів",
        address="вул. Промислова, 42",
        capacity=10,
        hours="3",
        categories=(ProjectCategoryEnum.animals,),
        tags=("притулок", "собаки"),
    )
    await s.requests(dogs, "andriy", accepted=("ivan",), pending=("kateryna",))
    fair = await s.project(
        paws,
        title="Ярмарок прилаштування тварин",
        description="Знайомимо відвідувачів із тваринами й допомагаємо оформити документи.",
        starts_in_days=-30,
        city="Львів",
        address="площа Ринок",
        capacity=15,
        hours="6",
        categories=(ProjectCategoryEnum.animals,),
        tags=("прилаштування",),
    )
    await s.attendances(
        fair,
        "andriy",
        {"sofiia": "6", "bohdan": "5"},
        {"sofiia": (5, 4), "bohdan": (4, 4)},
    )
    await s.project(
        paws,
        title="Збір кормів у торговому центрі",
        description="Збираємо корми й ліки для притулку на вході до ТЦ.",
        starts_in_days=8,
        status=ProjectStatusEnum.cancelled,
        city="Львів",
        address="ТЦ «Форум Львів»",
        categories=(ProjectCategoryEnum.animals, ProjectCategoryEnum.fundraising),
        cancel_reason="ТЦ не погодив акцію на цю дату, перенесемо пізніше.",
    )

    # Освітній десант
    await s.project(
        edu,
        title="Онлайн-репетиторство з математики для 9 класу",
        description="Готуємо школярів до НМТ: заняття в Zoom двічі на тиждень.",
        starts_in_days=7,
        hours="2",
        categories=(ProjectCategoryEnum.education, ProjectCategoryEnum.idp),
        tags=("математика", "онлайн"),
        level=ExperienceLevelEnum.interested,
    )
    await s.project(
        edu,
        title="Нічне чергування на гарячій лінії",
        description="Відповідаємо на дзвінки батьків про евакуацію шкіл. Лише для повнолітніх.",
        starts_in_days=9,
        duration=timedelta(hours=8),
        hours="8",
        capacity=6,
        categories=(ProjectCategoryEnum.idp, ProjectCategoryEnum.social),
        tags=("гаряча_лінія",),
        adult_only=True,
    )
    camp = await s.project(
        edu,
        title="Літній табір для дітей ВПО",
        description="Десять днів занять, ігор і екскурсій для дітей переселенців.",
        starts_in_days=-60,
        duration=timedelta(days=10),
        status=ProjectStatusEnum.completed,
        city="Харків",
        address="вул. Сумська, 35",
        capacity=10,
        hours="80",
        categories=(ProjectCategoryEnum.children, ProjectCategoryEnum.idp),
        tags=("табір",),
    )
    # Наталія — 160 годин (рівень «Аматор»), Софія — 90 разом з іншими проєктами («Зацікавлений»)
    await s.attendances(
        camp,
        "iryna",
        {"nataliia": "160", "sofiia": "80", "oleksii": "40"},
        {"nataliia": (5, 5), "sofiia": (5, 5)},
    )
    return True


async def main() -> None:
    async with DbSessionLocal() as session:
        if await seed(session):
            await session.commit()
            print(f"Демо-дані додано. Адміністратор: {ADMIN_EMAIL}")
        else:
            print("Демо-дані вже є: нічого не змінено")


if __name__ == "__main__":
    asyncio.run(main())
