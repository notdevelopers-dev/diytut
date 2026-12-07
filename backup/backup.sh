#!/bin/sh
# Резервні копії БД і фото (SCRUM-189). Працює в сервісі backup з compose.yml:
#   backup.sh        — копія одразу після старту, далі кожні BACKUP_INTERVAL_HOURS годин;
#   backup.sh once   — одна копія зараз, наприклад перед ризикованим оновленням;
#   backup.sh check  — healthcheck: чи є свіжа копія БД.
# Підключення до БД — зі змінних PGHOST, PGUSER, PGPASSWORD, PGDATABASE.
set -eu

BACKUP_DIR=/backups
MEDIA_DIR=/media
INTERVAL_HOURS="${BACKUP_INTERVAL_HOURS:-24}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

# Копії містять персональні дані: читати їх може лише власник файлів
umask 077

now() {
    date -u +%Y-%m-%dT%H:%M:%SZ
}

backup_once() {
    stamp=$(date -u +%Y%m%d-%H%M%S)
    db_part="$BACKUP_DIR/.db-$stamp.part"
    media_part="$BACKUP_DIR/.media-$stamp.part"
    # Спершу пишемо в тимчасові файли: обірвана копія не виглядатиме як готова
    trap 'rm -f "$db_part" "$media_part"' EXIT

    pg_dump --format=custom --no-owner --file="$db_part"
    tar --create --gzip --numeric-owner --file="$media_part" --directory="$MEDIA_DIR" .
    mv "$db_part" "$BACKUP_DIR/db-$stamp.dump"
    mv "$media_part" "$BACKUP_DIR/media-$stamp.tar.gz"

    # Старі копії видаляються лише після вдалої нової, тож після перерви в роботі
    # останні копії не зникнуть
    find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'media-*.tar.gz' \) \
        -mtime +"$KEEP_DAYS" -delete
    # Тимчасові файли копії, яку обірвало вимкнення сервера
    find "$BACKUP_DIR" -maxdepth 1 -type f -name '.*.part' -mmin +60 -delete
    echo "$(now) копію збережено: db-$stamp.dump, media-$stamp.tar.gz"
}

check() {
    # Остання копія БД не старша за інтервал і годину запасу
    max_age_minutes=$((INTERVAL_HOURS * 60 + 60))
    [ -n "$(find "$BACKUP_DIR" -maxdepth 1 -name 'db-*.dump' -mmin -"$max_age_minutes")" ]
}

case "${1:-loop}" in
    once)
        backup_once
        ;;
    check)
        check
        ;;
    loop)
        # Зупинка контейнера (SIGTERM) не чекає кінця sleep: wait переривається сигналом
        sleeper=
        trap '[ -n "$sleeper" ] && kill "$sleeper" 2>/dev/null; exit 0' TERM INT
        while true; do
            # Окремий процес: у ньому set -e зупиняє копію на першій помилці, а цикл живе далі
            sh "$0" once || echo "$(now) резервну копію не створено, див. помилку вище" >&2
            sleep $((INTERVAL_HOURS * 3600)) &
            sleeper=$!
            wait "$sleeper"
        done
        ;;
    *)
        echo "Використання: $0 [once|check]" >&2
        exit 2
        ;;
esac
