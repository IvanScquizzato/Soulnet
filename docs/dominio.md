# Soulnet — Modelo de dominio

> Parte de la documentación de diseño de Soulnet. El índice, los principios y las reglas para trabajar están en `CLAUDE.md`, en la raíz del repo.

## Modelo de dominio
Las entidades de la red social y cómo se relacionan. `DatosDeEstilo` es el objeto del "Modelo de estilo (v0)" (con `textStyles` y `layers`); `Fragmento`, `Galeria` e `ItemDeGaleria` son `text` y `gallery` del post.

```mermaid
classDiagram
  class Cuenta {
    +id
    +email
    +emailVerificado
    +creadaEn
  }
  class Sesion {
    +id
    +venceEn
  }
  class ProveedorVinculado {
    +proveedor
    +idEnElProveedor
  }
  class Usuario {
    +id
    +nombreDeUsuario
    +nombreVisible
    +avatar
    +bio
    +creadoEn
  }
  class Seguimiento {
    +fecha
  }
  class Post {
    +id
    +publicadoEn
    +borradoEn
    +puntos
  }
  class MeGusta {
    +fecha
  }
  class Feed {
    +actualizadoEn
    +primerLote
  }
  class ItemDeFeed {
    +lote
    +posicion
    +fuentes
    +mostradoEn
  }
  class EstiloGuardado {
    +guardadoEn
  }
  class Estilo {
    +id
    +nombre
    +creadoEn
  }
  class VersionDeEstilo {
    +numero
    +tipo
    +nombre
    +creadaEn
    +publica
    +publicadaEn
    +vectorEstetico
    +rasgos
  }
  class DatosDeEstilo {
    +version
    +textoBase
    +acento
    +marco
    +estiloDeGaleria
  }
  class EstiloDeTexto {
    +id
    +nombre
    +escala
    +color
    +efecto
  }
  class Tipografia {
    +id
    +nombre
    +familia
  }
  class Elemento {
    +id
    +tipo
    +ubicacion
    +x, y, w, h
    +forma
    +transicion
  }
  class Animacion {
    +efecto
    +enFuncionDe
    +intensidad
    +duracion
    +ciclos
  }
  class Fragmento {
    +t
    +f
  }
  class Galeria {
    +lugar
  }
  class ItemDeGaleria {
    +orden
  }
  class Archivo {
    +id
    +tipo
    +url
    +ancho, alto
    +duracion
  }

  %% Cuentas
  Cuenta "1" -- "0..1" Usuario : perfil
  Cuenta "1" *-- "0..*" Sesion
  Cuenta "1" *-- "0..*" ProveedorVinculado

  %% Social
  Usuario "1" *-- "0..*" Post : publica
  Usuario "1" *-- "1" Feed : ve
  Seguimiento "0..*" --> "1" Usuario : seguidor
  Seguimiento "0..*" --> "1" Usuario : seguido
  Post "0..*" --> "0..1" Post : respondeA
  Post "0..*" --> "0..1" Post : cita
  Post "1" *-- "0..*" MeGusta : recibe
  MeGusta "0..*" --> "1" Usuario : dadoPor
  Feed "1" *-- "0..*" ItemDeFeed : items
  ItemDeFeed "0..*" --> "1" Post : muestra
  Post "0..*" --> "0..1" Post : estiloDesde
  EstiloGuardado "0..*" --> "0..1" Post : desdePost

  %% Estilos
  Usuario "0..*" --> "0..*" Tipografia : fuentesGuardadas
  EstiloGuardado "0..*" --> "1" Usuario : usuario
  EstiloGuardado "0..*" --> "1" Estilo : estilo
  Estilo "0..*" --> "1" Usuario : autorOriginal
  Estilo "1" *-- "1..*" VersionDeEstilo : versiones
  VersionDeEstilo "0..*" --> "1" Usuario : autor
  VersionDeEstilo "0..*" --> "0..1" VersionDeEstilo : basadaEn
  VersionDeEstilo "1" *-- "1" DatosDeEstilo : datos
  Post "0..*" --> "1" VersionDeEstilo : usa
  Usuario "0..*" --> "0..1" VersionDeEstilo : perfil
  DatosDeEstilo "0..*" --> "1" Tipografia : base
  DatosDeEstilo "0..*" --> "0..1" Tipografia : nombre (vacia es Base)
  DatosDeEstilo "1" *-- "0..*" EstiloDeTexto : extras
  EstiloDeTexto "0..*" --> "0..1" Tipografia : vacia es Base
  DatosDeEstilo "1" *-- "1..*" Elemento : elementos
  Elemento "0..1" o-- "0..*" Elemento : dentro de
  Elemento "1" *-- "0..4" Animacion
  Elemento "0..*" --> "0..1" Archivo : imagen deco

  %% Contenido
  Post "1" *-- "1..*" Fragmento : texto
  Fragmento "0..*" --> "0..1" EstiloDeTexto : vacio es Base
  Fragmento "0..*" --> "0..1" Tipografia : fuente propia
  Post "1" *-- "0..1" Galeria
  Galeria "1" *-- "1..16" ItemDeGaleria
  ItemDeGaleria "0..*" --> "1" Archivo
```

- **Estilos con versiones:** un `Estilo` es un conjunto de versiones (`VersionDeEstilo`, numeradas desde 1 dentro del estilo), cada una con sus `DatosDeEstilo`. **Una versión no se puede modificar nunca.** Una versión puede tener un **nombre propio** (opcional).
- **Modificar un estilo es crear una versión:** cualquier usuario que tenga un estilo puede modificarlo, y al guardar se crea una versión nueva **del mismo estilo**, con el número siguiente, con ese usuario como **autor** (`VersionDeEstilo.autor`) y con `basadaEn` apuntando a la versión de la que partió. Los posts que usaron otras versiones no cambian. **Toda modificación de un estilo crea una versión nueva**, y un estilo solo se modifica en la **pantalla de creación**: abierta desde Mis estilos (Modificar) o, al postear, desde "Nuevo" o el "+" de las versiones; ahí se elige qué estilo y qué versión se modifica (Estilos → Mis estilos), y al guardar se crea la versión. El paso de escribir un post no modifica ningún estilo. Ninguna otra pantalla cambia un estilo.
- **Autor original:** `Estilo.autorOriginal` es quien creó el estilo, el autor de su versión 1. Cada versión registra además su propio autor.
- **Versiones privadas y públicas:** una versión nueva es **privada** (solo su autor la ve y la usa) hasta que su autor la hace **pública**, de una de dos formas: publicando un post con esa versión (al publicarlo, la versión pasa a pública) o marcándola como pública desde un menú. **Una versión pública nunca vuelve a ser privada**, aunque se borren los posts que la usan.
- **Ver versiones:** cualquier usuario puede ver las versiones públicas de un estilo y, además, las privadas de las que es autor.
- **Posts y versiones:** al publicar, el usuario elige qué versión de qué estilo usa, entre las que puede ver. Cada post usa una versión concreta (`Post.usa`), y cada versión sabe qué posts la usan.
- **Versiones de post y de perfil:** cada versión es de un tipo (`VersionDeEstilo.tipo`): **post** o **perfil**. Un mismo estilo puede tener versiones de los dos tipos, con una sola numeración. Un post usa una versión de post; un usuario puede tener puesta una versión de perfil (`Usuario.perfil`, 0..1), que pasa a ser pública al ponerla. `basadaEn` puede apuntar a una versión del otro tipo (el estilo se convierte). Ver "Editor de perfil".
- **Tener un estilo:** `EstiloGuardado` une usuarios y estilos, con la fecha. Un estilo puede estar guardado por muchos usuarios y un usuario puede tener muchos estilos. Copiar el estilo del post de otro usuario es guardar ese mismo estilo: no se crea uno nuevo, así que el autor original queda registrado. Quien crea un estilo lo tiene guardado desde el principio.
- **De qué post vino un estilo:** `EstiloGuardado.desdePost` es el post desde cuyo pie se guardó el estilo (vacío si se guardó desde otro lugar, si ya se tenía o si el post es propio), y `Post.estiloDesde` copia ese post al publicar con ese estilo. Sirven para sumarle puntos al post que inspiró a otros (ver "Puntos de un post" en "Feed y recomendación").
- **Vector estético:** cada `VersionDeEstilo` de post guarda un vector que resume cómo se ve, calculado una sola vez al crearla (ver "Vector estético" en "Feed y recomendación"). `Post.puntos` es la suma con pesos de sus interacciones, recalculada cada pocos minutos.
- **Rasgos:** cada `VersionDeEstilo` (de post y de perfil) guarda también sus rasgos: etiquetas de lo que tiene (tipografías, colores, formas, movimiento, marco…), calculadas una sola vez al crearla. Los usa la búsqueda (ver "Rasgos de un estilo" en "Búsqueda").
- **Nadie elimina un estilo:** un usuario solo puede dejar de tenerlo (se borra su `EstiloGuardado`). El estilo y sus versiones siguen existiendo, porque hay posts que las usan; esto vale también para el autor.
- **Métricas:** cuántos usuarios tienen guardado un estilo (la cantidad de sus `EstiloGuardado`) y qué posts usa cada versión (`VersionDeEstilo` → posts).
- **Tipografías:** catálogo global de fuentes (las 13 familias y las que agregan los usuarios); no pertenecen a ningún estilo, así que cualquier estilo puede usar cualquiera. Un estilo usa varias: la del texto Base, la del nombre (vacía = "Como Base") y las de sus estilos de texto extra (vacía = "Como Base"). Además, cada usuario tiene sus **fuentes guardadas** (`Usuario.fuentesGuardadas`), aparte de las que usan sus estilos, y puede usar cualquiera en cualquier estilo. Al escribir un post también puede aplicar sus fuentes guardadas a partes del texto: queda en el fragmento (`f`), no en el estilo. Un usuario puede agregar fuentes nuevas, además de las del catálogo inicial. Las fuentes no tienen versiones, autor ni historial (no se registra quién agregó cada una): guardarlas o dejar de tenerlas solo cambia esa lista.
- **Respuestas:** no hay comentarios aparte. Una respuesta es un `Post` con `respondeA` apuntando al post que responde, y tiene todo lo que tiene cualquier post (estilo, texto, elementos, galería, me gusta y sus propias respuestas). Se puede responder a una respuesta, sin límite de profundidad. Un post que no responde a nada tiene `respondeA` vacío. `respondeA` no puede formar ciclos (un post solo puede responder a uno publicado antes). Las respuestas **no aparecen en la feed**: se ven solo debajo del post que responden, al tocar un botón en ese post.
- **Citas:** un post puede citar a otro (`Post.cita`, 0..1). Solo puede citar a un post publicado antes, que no esté borrado al citarlo, y nunca a sí mismo (así no hay ciclos). Cualquier post puede citar y ser citado, también las respuestas (hoy la interfaz solo cita desde un post nuevo, no desde una respuesta). Si el citado se borra después, la cita se conserva y muestra que fue borrado. La cantidad de citas de un post es la de posts no borrados que lo citan. Al servir un post que cita, el servidor manda también el post citado (con su texto, su galería y la clave de su versión de estilo, que viaja como la de cualquier post: ver "Versiones de estilo: se mandan una sola vez" en "Tecnología") y, si el citado cita a otro, solo el @usuario de ese otro.
- **Borrar posts:** un post se puede borrar. Sus datos se conservan todos (texto, versión de estilo, galería, me gusta): solo queda **marcado como borrado** (`Post.borradoEn`) y, en lugar de su contenido, se muestra un mensaje que dice que fue borrado. No se muestra nada más del post: ni su Fondo ni lo de Alrededor. Sus respuestas no se eliminan y siguen apuntando a él.
- **Adjuntos y decoración:** las fotos y videos adjuntos son contenido del post (`Galeria`, hasta 16, imágenes y videos mezclados); las imágenes de decoración son elementos del estilo. Las dos apuntan a un `Archivo` (imagen o video subido), que se comparte por id.
- **Me gusta:** clase propia con fecha; único por usuario + post. Así el post sabe quiénes le dieron me gusta y cuándo.
- **Seguimiento:** clase propia con fecha; único por seguidor + seguido, y nadie se sigue a sí mismo.
- **Feed:** una por usuario ("Para vos" con cuenta), armada por lotes: cada `ItemDeFeed` es un post en una posición de un lote, con las fuentes de donde vino y cuándo se le mostró al usuario. `primerLote` es el lote con el que empezó la última feed, que vuelve a mostrarse cuando no hay posts nuevos. No tiene respuestas. Los posts siguen siendo de sus autores. Cómo se arma: ver "Feed y recomendación".
- **Cuenta y Usuario:** la `Cuenta` es cómo se entra (email verificado, los proveedores vinculados, Google o Apple, y las sesiones); el `Usuario` es el perfil público (@usuario, nombre visible, avatar, bio) al que apunta todo lo demás. Una cuenta tiene 0 o 1 usuario: 0 mientras no eligió su @usuario. El email nunca es público. Ver "Cuentas e inicio de sesión". La bio es texto con estilos (fragmentos, como el texto de un post) y el avatar, un `Archivo`; los dos son contenido, no estilo.
