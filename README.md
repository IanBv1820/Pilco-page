# Pilco&Pilco Negocios Unidos

Tienda de desechables en Quito (Av. Lizardo Ruiz y Díaz Arias).

La página entera está en `index.html` (CSS y JS adentro) y las fotos en `img/`. Se publica en Cloudflare (Worker `descartables-pyp`, Workers Builds) desde la rama `main`. Los catálogos salen de la base D1 `pilco-cargador` y se editan en `/admin`.

## Claves y secretos
- Ninguna clave va escrita en este repositorio (es público). La clave del administrador es el secreto `CLAVE_CARGADOR` del Worker en Cloudflare (Workers → descartables-pyp → Settings → Variables and Secrets, tipo *Secret*).
- Cuando se conecte la API de Perseo, su clave se guarda igual, como secreto (p. ej. `PERSEO_API_KEY`), y solo la usa el Worker (`env.PERSEO_API_KEY`). Nunca en index.html ni en admin/, porque eso lo ve cualquiera.
- Para probar en la compu se usa un archivo `.dev.vars`, que no se sube (el .gitignore solo deja pasar los archivos de la página).
