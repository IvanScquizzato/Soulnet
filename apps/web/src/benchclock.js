// Prueba de rendimiento: en modo captura (?shot=…) el reloj de las animaciones queda quieto en 0, como en la app.
if (new URLSearchParams(location.search).has('shot')) performance.now = () => 0;
