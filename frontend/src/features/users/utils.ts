/**
 * Назви полів профілю волонтера (реєстрація й редагування) для помилок бекенду поза полем
 * (getApiErrorMessage)
 */
export const USER_FIELD_LABELS: Partial<Record<string, string>> = {
  first_name: 'Ім’я',
  last_name: 'Прізвище',
  patronymic: 'По батькові',
  nickname: 'Нікнейм',
  phone: 'Телефон',
  birth_date: 'Дата народження',
  gender: 'Стать',
  city_id: 'Місто',
  bio: 'Біографія',
}
