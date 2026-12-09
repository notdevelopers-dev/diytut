import enum
from decimal import Decimal


# Рівні досвіду волонтера за сумою підтверджених годин (R-27, від нижчого до вищого).
# Спільні для мінімальних вимог проєкту й рівня в профілі, тому окремо від обох моделей
class ExperienceLevelEnum(enum.StrEnum):
    novice = enum.auto()
    interested = enum.auto()
    amateur = enum.auto()
    experienced = enum.auto()
    pro = enum.auto()


# Верхні межі рівнів у підтверджених годинах, включно (R-27): 50 годин — ще novice,
# 50.5 — уже interested. Усе понад останню межу — pro
LEVEL_UPPER_BOUNDS: tuple[tuple[Decimal, ExperienceLevelEnum], ...] = (
    (Decimal(50), ExperienceLevelEnum.novice),
    (Decimal(150), ExperienceLevelEnum.interested),
    (Decimal(300), ExperienceLevelEnum.amateur),
    (Decimal(500), ExperienceLevelEnum.experienced),
)

_LEVEL_ORDER = list(ExperienceLevelEnum)


def level_for_hours(hours: Decimal) -> ExperienceLevelEnum:
    """Рівень досвіду за сумою підтверджених годин."""
    for upper_bound, level in LEVEL_UPPER_BOUNDS:
        if hours <= upper_bound:
            return level
    return ExperienceLevelEnum.pro


def meets_level(actual: ExperienceLevelEnum, required: ExperienceLevelEnum) -> bool:
    """Чи досягає рівень волонтера мінімального рівня, який вимагає проєкт."""
    return _LEVEL_ORDER.index(actual) >= _LEVEL_ORDER.index(required)


def min_hours_exclusive(level: ExperienceLevelEnum) -> Decimal | None:
    """Скільки годин треба перевищити, щоб мати щонайменше рівень level, — те саме правило,
    що й meets_level, для умов SQL; None — підходить будь-яка сума."""
    index = _LEVEL_ORDER.index(level)
    if index == 0:
        return None
    return LEVEL_UPPER_BOUNDS[index - 1][0]


# Найменший крок годин: numeric(5, 2). Рівень підвищується, коли години строго перевищують межу,
# тож до наступного рівня бракує на цей крок більше, ніж до самої межі
HOURS_STEP = Decimal("0.01")


def next_level_info(hours: Decimal) -> tuple[ExperienceLevelEnum, Decimal] | None:
    """Наступний рівень і скільки годин бракує, щоб його досягти; None для найвищого рівня."""
    for upper_bound, level in LEVEL_UPPER_BOUNDS:
        if hours <= upper_bound:
            next_level = _LEVEL_ORDER[_LEVEL_ORDER.index(level) + 1]
            return next_level, (upper_bound - hours + HOURS_STEP).quantize(HOURS_STEP)
    return None
