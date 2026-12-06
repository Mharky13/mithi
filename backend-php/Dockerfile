FROM php:8.3-apache

# Install CA certificates (required for TiDB SSL) and MySQL drivers
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    && docker-php-ext-install pdo pdo_mysql mysqli \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# Enable Apache mod_rewrite and pass Authorization header to PHP
RUN a2enmod rewrite headers setenvif \
    && printf 'SetEnvIf Authorization "(.*)" HTTP_AUTHORIZATION=$1\n' > /etc/apache2/conf-available/auth-header.conf \
    && a2enconf auth-header

# Copy your project files into Apache's web root
COPY . /var/www/html/
RUN chown -R www-data:www-data /var/www/html

EXPOSE 80
