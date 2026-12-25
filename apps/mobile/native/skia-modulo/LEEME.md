# Archivos cambiados de @shopify/react-native-skia 2.14.0

La app necesita estos archivos en lugar de los del paquete: registran `Skia.Feed` y suman al build el hilo de render (`native/skia/SpikeFeedThread.cpp`). Después de instalar las dependencias, copiar todo menos este archivo sobre `node_modules/@shopify/react-native-skia/`, con las mismas carpetas.

Son los archivos que tienen la marca "Spike" o "Soulnet". Para cambiar uno, cambiarlo en `node_modules` y volver a copiarlo acá.

No están en git, porque se generan: `android/local.properties` (la ruta del SDK de Android) y `android/app/debug.keystore` (la clave de prueba, que crea `npx expo prebuild`).
