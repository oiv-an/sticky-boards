# Frontend build
FROM node:22-alpine AS frontend
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json frontend/
RUN cd frontend && npm ci
COPY frontend frontend
COPY public public
RUN cd frontend && npm run build

# PHP application behind Apache; public/.htaccess sends /api to Symfony and everything else to the SPA
FROM php:8.4-apache
RUN apt-get update && apt-get install -y --no-install-recommends unzip \
    && rm -rf /var/lib/apt/lists/* \
    && docker-php-ext-install pdo_mysql opcache \
    && a2enmod rewrite \
    && sed -ri 's!/var/www/html!/var/www/html/public!g' /etc/apache2/sites-available/*.conf \
    && sed -ri 's!AllowOverride None!AllowOverride All!g' /etc/apache2/apache2.conf \
    # Container variables must reach $_ENV, otherwise the placeholders from .env win
    && echo 'variables_order=EGPCS' > /usr/local/etc/php/conf.d/env.ini
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
WORKDIR /var/www/html
ENV APP_ENV=prod COMPOSER_ALLOW_SUPERUSER=1
COPY composer.json composer.lock symfony.lock ./
RUN composer install --no-dev --no-scripts --no-interaction --prefer-dist
COPY . .
COPY --from=frontend /app/public public
# Files copied from the host may be readable by their owner only
RUN composer dump-autoload --no-dev --classmap-authoritative \
    && chmod -R a+rX . \
    && mkdir -p var && chown -R www-data:www-data var
EXPOSE 80
CMD ["sh", "-c", "php bin/console doctrine:migrations:migrate --no-interaction --allow-no-migration && php bin/console cache:warmup && chown -R www-data:www-data var && exec apache2-foreground"]
