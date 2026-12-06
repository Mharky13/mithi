FROM php:8.3-apache

# Install CA certificates (required for TiDB SSL) and MySQL drivers
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    && docker-php-ext-install pdo pdo_mysql mysqli \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# Enable Apache mod_rewrite for clean API routes
RUN a2enmod rewrite

# Copy your project files into Apache's web root
COPY . /var/www/html/
RUN chown -R www-data:www-data /var/www/html

EXPOSE 80
