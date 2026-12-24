# Política de seguridad

**Idioma / Language:** [Español](SECURITY.md) · [English](SECURITY.en.md)

## Cómo reportar una vulnerabilidad

Usá el reporte privado de vulnerabilidades de GitHub: en el repositorio, **Security → Report a vulnerability** (Private Vulnerability Reporting). Así el reporte queda visible solo para el mantenedor hasta que se publique un fix.

No abras un issue público para una vulnerabilidad.

## Qué no publicar en issues ni PRs

- Detalles explotables de una vulnerabilidad sin corregir.
- Claves, tokens, contraseñas, `.env` o cualquier secreto.
- Datos personales o coordenadas de viviendas o puntos particulares.
- Volcados de base de datos o datasets privados.

## Versiones soportadas

Solo la rama `main` recibe correcciones de seguridad. Pronostica Ysyry PY está en versión 0.1 en desarrollo; no hay releases con soporte extendido.

## Alcance

Incluye el código de `pipelines/`, `apps/web/`, los workflows de `.github/` y la configuración de despliegue. No incluye los servicios de terceros (DMH, ANNP, Copernicus, OpenStreetMap, OpenFreeMap, Nominatim), que deben reportarse a sus responsables.

## Secretos y claves

- La **anon key** de Supabase es pública por diseño: está pensada para usarse en el cliente, y su seguridad depende de las políticas de acceso (RLS). Que aparezca en el código o en el navegador no es una vulnerabilidad por sí sola.
- La **service role key** de Supabase nunca va al repositorio, ni al código de la web ni a los logs. Si se filtra, rotala de inmediato desde el panel de Supabase y reportala por el canal privado.
- Los secretos de CI se cargan en *Settings → Secrets and variables → Actions* y no se commitean.
