#pragma once
// Decimocuarta prueba, prepcpp (docs/tecnologia.md, "Preparar antes, y una sola vez"): preparar un post y dibujar sus cajas
// en C++, en los hilos de armado. Es lo mismo que hacen en JavaScript src/render/prep.js (prepPost, prepFondo), atlas.js
// (buildProgram, buildFondo), arm3.js (template) y draw.js / raster.js (drawSprite), con las mismas cuentas en double y en
// el mismo orden: JavaScript sigue siendo la fuente y check14.js compara todo.
// - Entra el post en JSON, ya pasado por clean() en JavaScript (principio 2), una sola vez al llegar a la feed (prepPost).
//   Los polígonos de las formas, las fuentes del catálogo y las proporciones de la galería también llegan de JavaScript
//   (prepInit), para no tenerlos en dos lugares. Los textos en mayúsculas y las iniciales los manda JavaScript hechos (tu,
//   ini): pasar a mayúsculas como toUpperCase() necesita las tablas de Unicode.
// - Lo preparado queda acá con una clave (prepRun) hasta que JavaScript la suelta (prepDrop).
// - Cubre las opciones de la base: mclip, arm3 y merge (lo quieto y lo que se mueve igual, junto), sin vocc ni vsplit (si no, App.js avisa).
// Se incluye desde SpikeFeed.h (usa su Prog, su FEl y su cola).
#include <array>
#include "JsiSkFontMgrFactory.h"
#include "JsiSkSVGFactory.h"
#include "JsiSkTypefaceFontProvider.h"
#include "third_party/base64.h"

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdocumentation"
#include "include/core/SkBlurTypes.h"
#include "include/core/SkMaskFilter.h"
#include "include/core/SkPathBuilder.h"
#include "include/core/SkPathUtils.h"
#include "include/core/SkPicture.h"
#include "include/core/SkPictureRecorder.h"
#include "include/core/SkBBHFactory.h"
#include "include/effects/SkDashPathEffect.h"
#include "include/effects/SkGradient.h"
#include "include/effects/SkPerlinNoiseShader.h"
#include "include/pathops/SkPathOps.h"
#include "include/utils/SkParsePath.h"
#include "modules/skparagraph/include/ParagraphBuilder.h"
#include "modules/skparagraph/include/TypefaceFontProvider.h"
#ifdef __APPLE__
#include "modules/skunicode/include/SkUnicode_libgrapheme.h"
#else
#include "modules/skunicode/include/SkUnicode_icu.h"
#endif
#include "modules/svg/include/SkSVGDOM.h"
#pragma clang diagnostic pop

#include <atomic>
#include <map>
#include <unordered_set>
#include <string_view>

// (sin contraer multiplicaciones y sumas: así dan lo mismo que en JavaScript)
#pragma clang fp contract(off)
namespace snprep {
namespace sp = skia::textlayout;
using snfeed::OPS;

// ---------- JSON (lo que escribe JSON.stringify) ----------
struct J {
  enum T : uint8_t { NUL, BOOL, NUM, STR, ARR, OBJ } t = NUL;
  bool b = false;
  double n = 0;
  std::string s;
  std::vector<J> a;
  std::vector<std::pair<std::string, J>> o;
  const J *get(const char *k) const {
    if (t != OBJ) return nullptr;
    for (auto &x : o) if (x.first == k) return x.second.t == NUL ? nullptr : &x.second;
    return nullptr;
  }
  double num(const char *k, double d = 0) const { auto x = get(k); return x && x->t == NUM ? x->n : d; }
  const std::string &str(const char *k) const { static const std::string e; auto x = get(k); return x && x->t == STR ? x->s : e; }
  bool flag(const char *k) const { auto x = get(k); return x && ((x->t == BOOL && x->b) || (x->t == NUM && x->n != 0) || (x->t == STR && !x->s.empty())); }
};
struct Parser {
  const char *p, *e;
  [[noreturn]] void bad() { throw std::runtime_error("prepcpp: JSON mal formado"); }
  void ws() { while (p < e && (*p == ' ' || *p == '\n' || *p == '\t' || *p == '\r')) p++; }
  static void utf8(std::string &out, uint32_t c) {
    if (c < 0x80) out += static_cast<char>(c);
    else if (c < 0x800) { out += static_cast<char>(0xC0 | (c >> 6)); out += static_cast<char>(0x80 | (c & 63)); }
    else if (c < 0x10000) { out += static_cast<char>(0xE0 | (c >> 12)); out += static_cast<char>(0x80 | ((c >> 6) & 63)); out += static_cast<char>(0x80 | (c & 63)); }
    else { out += static_cast<char>(0xF0 | (c >> 18)); out += static_cast<char>(0x80 | ((c >> 12) & 63)); out += static_cast<char>(0x80 | ((c >> 6) & 63)); out += static_cast<char>(0x80 | (c & 63)); }
  }
  uint32_t hex4() {
    if (e - p < 4) bad();
    uint32_t v = 0;
    for (int i = 0; i < 4; i++) {
      const char c = *p++;
      v = v * 16 + (c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : (bad(), 0));
    }
    return v;
  }
  std::string string() {
    std::string out;
    if (p >= e || *p != '"') bad();
    p++;
    for (;;) {
      const char *q = p;
      while (q < e && *q != '"' && *q != '\\') q++;
      out.append(p, q);
      p = q;
      if (p >= e) bad();
      if (*p++ == '"') return out;
      if (p >= e) bad();
      const char c = *p++;
      if (c == 'n') out += '\n'; else if (c == 't') out += '\t'; else if (c == 'r') out += '\r'; else if (c == 'b') out += '\b'; else if (c == 'f') out += '\f';
      else if (c == 'u') {
        uint32_t v = hex4();
        if (v >= 0xD800 && v < 0xDC00 && e - p >= 6 && p[0] == '\\' && p[1] == 'u') {
          const char *save = p;
          p += 2;
          const uint32_t lo = hex4();
          if (lo >= 0xDC00 && lo < 0xE000) v = 0x10000 + ((v - 0xD800) << 10) + (lo - 0xDC00); else p = save;
        }
        if (v >= 0xD800 && v < 0xE000) v = 0xFFFD;
        utf8(out, v);
      } else out += c;
    }
  }
  J value(int depth = 0) {
    if (depth > 40) bad();
    ws();
    if (p >= e) bad();
    J j;
    const char c = *p;
    if (c == '{') {
      j.t = J::OBJ; p++; ws();
      if (p < e && *p == '}') { p++; return j; }
      for (;;) {
        ws();
        auto k = string();
        ws();
        if (p >= e || *p++ != ':') bad();
        j.o.emplace_back(std::move(k), value(depth + 1));
        ws();
        if (p >= e) bad();
        const char d = *p++;
        if (d == '}') return j;
        if (d != ',') bad();
      }
    }
    if (c == '[') {
      j.t = J::ARR; p++; ws();
      if (p < e && *p == ']') { p++; return j; }
      for (;;) {
        j.a.push_back(value(depth + 1));
        ws();
        if (p >= e) bad();
        const char d = *p++;
        if (d == ']') return j;
        if (d != ',') bad();
      }
    }
    if (c == '"') { j.t = J::STR; j.s = string(); return j; }
    auto lit = [&](const char *w) { const size_t n = std::strlen(w); if (static_cast<size_t>(e - p) < n || std::strncmp(p, w, n)) bad(); p += n; };
    if (c == 't') { lit("true"); j.t = J::BOOL; j.b = true; return j; }
    if (c == 'f') { lit("false"); j.t = J::BOOL; return j; }
    if (c == 'n') { lit("null"); return j; }
    char *q = nullptr;
    j.n = std::strtod(p, &q); // (el texto termina en \0)
    if (q == p) bad();
    j.t = J::NUM;
    p = q;
    return j;
  }
};
inline J parse(const std::string &s) { Parser P{s.data(), s.data() + s.size()}; return P.value(); }

// ---------- lo que llega una sola vez ----------
using Pts = std::vector<std::pair<double, double>>;
struct Asset { sk_sp<SkImage> img; std::string svg; };
struct Tex { sk_sp<SkShader> shader; sk_sp<SkColorFilter> cf; };
struct Prepped;
// un lote de cajas (prepLot / prepBatch / prepTake)
struct Lot { std::shared_ptr<Prepped> P; int part = 0, strip = 0, n = 0; bool mesh = false, chk = false, draft = false; std::vector<double> boxes, out; };
struct Global {
  std::mutex mu;
  std::map<std::string, Pts> poly, pts; // POLY y samplePts() de @soulnet/model
  std::map<std::string, int> shape;     // el número de cada forma (feedc.js, shapeCode)
  std::vector<std::string> fonts;       // los ids de FMAP
  std::map<std::string, double> ratio;  // GAL_RATIO
  sk_sp<sp::TypefaceFontProvider> provider;
  sk_sp<SkFontMgr> system;
  std::atomic<int> fontGen{0};
  std::unordered_map<int, std::shared_ptr<Asset>> assets;
  std::unordered_map<int, std::shared_ptr<std::string>> posts; // el JSON de cada post de la feed
  std::unordered_map<int, std::shared_ptr<Prepped>> done;
  std::unordered_set<int> dropped; // claves que se soltaron antes de terminar de prepararse
  std::unordered_map<int, std::shared_ptr<Lot>> lots;
  int nLot = 0;
  std::mutex texMu;
  std::unordered_map<std::string, Tex> tex;
  static Global &get() { static Global *g = new Global(); return *g; }
  const Pts &polyOf(const std::string &sh) const { auto it = poly.find(sh); return it == poly.end() ? poly.at("rect") : it->second; }
  const Pts &ptsOf(const std::string &sh) const { auto it = pts.find(sh); return it == pts.end() ? pts.at("rect") : it->second; }
  int shapeOf(const std::string &sh) const { auto it = shape.find(sh); return it == shape.end() ? 0 : it->second; }
  bool font(const std::string &f) const { return std::find(fonts.begin(), fonts.end(), f) != fonts.end(); }
};

// ---------- colores ----------
// Skia.Color('rgba(r,g,b,a)') y la vuelta a SkColor de cada función del puente (JsiSkColor.h)
inline SkColor viaJs(SkColor c) {
  const auto f = SkColor4f::FromColor(c).array();
  return SkColorSetARGB(static_cast<U8CPU>(f[3] * 255), static_cast<U8CPU>(f[0] * 255), static_cast<U8CPU>(f[1] * 255), static_cast<U8CPU>(f[2] * 255));
}
inline SkColor rgba(int r, int g, int b, double a) {
  float x = static_cast<float>(a);
  x = x < 0 ? 0 : x > 1 ? 1 : x;
  return viaJs(SkColorSetARGB(static_cast<U8CPU>(x * 255), r, g, b));
}
struct RGB { int r = 0, g = 0, b = 0; };
inline RGB hexOf(const std::string &h) {
  RGB c;
  if (h.size() < 7) return c;
  auto d = [&](int i) { auto v = [](char q) { return q >= '0' && q <= '9' ? q - '0' : q >= 'a' && q <= 'f' ? q - 'a' + 10 : q >= 'A' && q <= 'F' ? q - 'A' + 10 : 0; }; return v(h[i]) * 16 + v(h[i + 1]); };
  c.r = d(1); c.g = d(3); c.b = d(5);
  return c;
}
inline SkColor col(const std::string &hex, double a = 1) { const RGB c = hexOf(hex); return rgba(c.r, c.g, c.b, a); }
inline double jsRound(double x) { return std::floor(x + 0.5); }
inline SkRect xywh(double x, double y, double w, double h) { return SkRect::MakeXYWH(static_cast<float>(x), static_cast<float>(y), static_cast<float>(w), static_cast<float>(h)); }
inline SkPoint pt(double x, double y) { return {static_cast<float>(x), static_cast<float>(y)}; }

// ---------- textos ----------
// Cada hilo, con su colección de fuentes de Skia. (El candado: un párrafo arma sus trazos la primera vez que se dibuja.)
struct Para {
  std::unique_ptr<sp::Paragraph> p;
  double h = 0;
  std::mutex mu;
  void paint(SkCanvas *c, double x, double y) { std::lock_guard<std::mutex> g(mu); p->paint(c, static_cast<float>(x), static_cast<float>(y)); }
};
struct TStyle { std::string font; double size = 0; std::string color; bool bold = false, italic = false, upper = false; double tracking = 0; std::string fx; };
struct Piece { sp::TextStyle st; std::string t; };
inline thread_local double t_txt = 0; // la CPU de los textos de esta preparación
inline std::shared_ptr<Para> para(const std::vector<Piece> &pieces, const std::string &align, double width) {
  const double c0 = snmesh::threadCpuMs();
  auto &G = Global::get();
  thread_local sk_sp<sp::FontCollection> fc;
  thread_local sk_sp<SkUnicode> uni;
  thread_local int gen = -1;
  if (gen != G.fontGen.load()) {
    gen = G.fontGen.load();
    fc = sk_make_sp<sp::FontCollection>();
    fc->setDefaultFontManager(G.system);
    if (G.provider) fc->setAssetFontManager(G.provider);
    fc->enableFontFallback();
#ifdef __APPLE__
    uni = SkUnicodes::Libgrapheme::Make();
#else
    uni = SkUnicodes::ICU::Make();
#endif
  }
  sp::ParagraphStyle ps;
  ps.setTextAlign(align == "center" ? sp::TextAlign::kCenter : align == "right" ? sp::TextAlign::kRight : sp::TextAlign::kLeft);
  auto b = sp::ParagraphBuilder::make(ps, fc, uni);
  for (const auto &x : pieces) { b->pushStyle(x.st); b->addText(x.t.c_str()); b->pop(); }
  auto out = std::make_shared<Para>();
  out->p = b->Build();
  out->p->layout(static_cast<float>(width));
  out->h = static_cast<double>(out->p->getHeight());
  t_txt += snmesh::threadCpuMs() - c0;
  return out;
}
inline std::vector<SkString> famOf(const std::string &id) { return {SkString(Global::get().font(id) ? id.c_str() : "inter"), SkString("inter")}; }
inline void shadows(sp::TextStyle &st, const std::string &fx, const std::string &accent, double size) {
  st.resetShadows();
  auto add = [&](SkColor c, double x, double y, double blur) { st.addShadow(sp::TextShadow(c, pt(x, y), blur)); };
  if (fx == "soft") add(rgba(0, 0, 0, 0.35), 0, 2, 3);
  else if (fx == "hard") add(col(accent), 0.08 * size, 0.08 * size, 0);
  else if (fx == "glow") { add(col(accent, 0.9), 0, 0, 0.06 * size); add(col(accent, 0.6), 0, 0, 0.225 * size); }
  else if (fx == "outline") {
    const double p = std::max(1.0, jsRound(size / 14));
    const double q[8][2] = {{-p, -p}, {p, -p}, {-p, p}, {p, p}, {0, p}, {0, -p}, {p, 0}, {-p, 0}};
    for (auto &x : q) add(col(accent), x[0], x[1], 0);
  } else if (fx == "3d") {
    const int n = static_cast<int>(std::max(3.0, jsRound(size / 6)));
    for (int i = 0; i < n; i++) add(col(accent), i + 1, i + 1, 0);
  }
}
enum Layer { L_ALL, L_PLAIN, L_FX, L_LETTERS };
inline sp::TextStyle tstyle(const TStyle &k, const std::string &accent, double leading, Layer ly = L_ALL) {
  sp::TextStyle st;
  st.setColor(ly == L_PLAIN ? SK_ColorBLACK : ly == L_FX ? SK_ColorTRANSPARENT : col(k.color));
  st.setFontFamilies(famOf(k.font));
  st.setFontSize(static_cast<float>(k.size));
  st.setFontStyle(SkFontStyle(k.bold ? SkFontStyle::kBold_Weight : SkFontStyle::kNormal_Weight, SkFontStyle::kNormal_Width, k.italic ? SkFontStyle::kItalic_Slant : SkFontStyle::kUpright_Slant));
  st.setHeight(static_cast<float>(leading));
  st.setHeightOverride(true);
  st.setHalfLeading(true);
  st.setLetterSpacing(static_cast<float>(k.tracking * k.size));
  if (ly == L_PLAIN || ly == L_LETTERS) st.resetShadows(); else shadows(st, k.fx, accent, k.size);
  return st;
}
inline sp::TextStyle uiStyle(const std::string &font, double size, SkColor c, bool bold, double height) {
  sp::TextStyle st;
  st.setColor(c);
  if (font.empty()) st.setFontFamilies({SkString("inter")}); else st.setFontFamilies(famOf(font));
  st.setFontSize(static_cast<float>(size));
  if (bold) st.setFontStyle(SkFontStyle(SkFontStyle::kBold_Weight, SkFontStyle::kNormal_Width, SkFontStyle::kUpright_Slant));
  if (height > 0) { st.setHeight(static_cast<float>(height)); st.setHeightOverride(true); st.setHalfLeading(true); }
  return st;
}

// ---------- el estilo ----------
struct Anim { int fx = 0, by = 0; double amt = 0, per = 0, cyc = 0; };
enum AFx { A_FLOAT, A_SWAY, A_ORBIT, A_PULSE, A_STRETCH, A_ROCK, A_SPIN, A_BLINK, A_RAINBOW };
struct Layer0 {
  std::string id, in, space, shape, color, text, tu, ts, align, tex, src, fit;
  int k = 0; // snfeed::Kind
  bool front = false, keep = false, hasAnims = false;
  double x = 0, y = 0, w = 0, h = 0, soft = 0, alpha = 1, scale = 0;
  std::vector<Anim> anims;
  double fw = 1, fh = 1; // (resolveKeep) su referencia
  const std::string &txt(bool up) const { return up ? tu : text; }
};
struct Style {
  TStyle base;
  std::string accent, nameFont, align, border, borderStyle, borderColor, borderLayer, shadow, galShape, galRatio, galDots;
  double leading = 1, pad = 0, borderW = 0, radius = 0, tilt = 0, galRadius = 0;
  bool galWide = false;
  struct TS { std::string id; TStyle k; std::string fontRef, colorRef, fxRef; double scale = 1; };
  std::vector<TS> ts;
  std::vector<Layer0> layers;
};
inline Style readStyle(const J &s) {
  static const std::map<std::string, int> KIND = {{"fig", snfeed::K_FIG}, {"tex", snfeed::K_TEX}, {"image", snfeed::K_IMAGE}, {"text", snfeed::K_TEXT}, {"group", snfeed::K_GROUP}};
  static const std::map<std::string, int> FX = {{"float", 0}, {"sway", 1}, {"orbit", 2}, {"pulse", 3}, {"stretch", 4}, {"rock", 5}, {"spin", 6}, {"blink", 7}, {"rainbow", 8}};
  static const std::map<std::string, int> BY = {{"time", 0}, {"scroll", 1}, {"both", 2}};
  auto of = [](const std::map<std::string, int> &m, const std::string &k) { auto it = m.find(k); return it == m.end() ? 0 : it->second; };
  Style S;
  S.accent = s.str("accent");
  S.base = {s.str("font"), s.num("size"), s.str("text"), s.flag("bold"), s.flag("italic"), s.flag("upper"), s.num("tracking"), s.str("textFx")};
  S.nameFont = s.str("nameFont"); S.align = s.str("align");
  S.borderW = s.num("border"); S.borderStyle = s.str("borderStyle"); S.borderColor = s.str("borderColor"); S.borderLayer = s.str("borderLayer");
  S.shadow = s.str("shadow"); S.leading = s.num("leading", 1); S.pad = s.num("pad"); S.radius = s.num("radius"); S.tilt = s.num("tilt");
  S.galShape = s.str("galShape"); S.galRatio = s.str("galRatio"); S.galDots = s.str("galDots"); S.galRadius = s.num("galRadius"); S.galWide = s.flag("galWide");
  if (auto t = s.get("textStyles")) for (auto &x : t->a) {
    Style::TS q;
    q.id = x.str("id"); q.fontRef = x.str("font"); q.colorRef = x.str("color"); q.fxRef = x.str("fx"); q.scale = x.num("scale", 1);
    q.k = {q.fontRef == "base" ? S.base.font : q.fontRef, S.base.size * q.scale, q.colorRef == "text" ? S.base.color : q.colorRef == "accent" ? S.accent : q.colorRef,
           x.flag("bold"), x.flag("italic"), x.flag("upper"), x.num("tracking"), q.fxRef == "base" ? S.base.fx : q.fxRef};
    S.ts.push_back(std::move(q));
  }
  if (auto L = s.get("layers")) for (auto &x : L->a) {
    Layer0 l;
    l.id = x.str("id"); l.in = x.str("in"); l.space = x.str("space"); l.shape = x.str("shape"); l.color = x.str("color"); l.text = x.str("text");
    l.tu = x.get("tu") ? x.str("tu") : l.text;
    l.ts = x.str("ts"); l.align = x.str("align"); l.tex = x.str("tex"); l.src = x.str("src"); l.fit = x.str("fit");
    l.k = of(KIND, x.str("kind"));
    l.front = x.flag("front"); l.keep = x.flag("keep");
    l.x = x.num("x"); l.y = x.num("y"); l.w = x.num("w"); l.h = x.num("h"); l.soft = x.num("soft"); l.alpha = x.num("alpha", 1); l.scale = x.num("scale");
    if (auto A = x.get("anims")) {
      l.hasAnims = true; // (como en JavaScript: una lista vacía también cuenta)
      for (auto &a : A->a) l.anims.push_back({of(FX, a.str("fx")), of(BY, a.str("by")), a.num("amt"), a.num("per"), a.num("cyc")});
    }
    S.layers.push_back(std::move(l));
  }
  return S;
}
inline const TStyle &resolveTS(const Style &s, const std::string &id) {
  if (id != "base") for (auto &t : s.ts) if (t.id == id) return t.k;
  return s.base;
}
// keep.js, resolveKeep. post / screen: { W, H } (0: el que falta)
inline std::vector<Layer0> resolveKeep(const std::vector<Layer0> &in, double pW, double pH, double sW, double sH) {
  std::vector<Layer0> L = in;
  bool any = false;
  for (auto &l : L) if (l.keep) any = true;
  if (!any) return L;
  for (size_t i = 0; i < L.size(); i++) {
    auto &l = L[i];
    double RW = 1, RH = 1;
    const Layer0 *c = nullptr;
    if (!l.in.empty()) for (size_t j = 0; j < i; j++) if (L[j].id == l.in) c = &L[j];
    if (c) { RW = c->w * c->fw; RH = c->h * c->fh; }
    else { const double a = l.space == "feed" ? sW : pW, b = l.space == "feed" ? sH : pH; if (a > 0 && b > 0) { RW = a; RH = b; } }
    l.fw = RW; l.fh = RH;
    if (l.keep) l.h = (l.h * RW) / RH;
  }
  return L;
}
using Layers = std::vector<Layer0>;
inline std::vector<const Layer0 *> kidsOf(const Layers &L, const Layer0 &l) { std::vector<const Layer0 *> o; for (auto &k : L) if (!k.in.empty() && k.in == l.id) o.push_back(&k); return o; }
inline std::vector<const Layer0 *> roots(const Layers &L, const char *space) { std::vector<const Layer0 *> o; for (auto &k : L) if (k.in.empty() && k.space == space) o.push_back(&k); return o; }
inline std::vector<const Layer0 *> aroundOf(const Layers &L, bool front) { std::vector<const Layer0 *> o; for (auto &k : L) if (k.in.empty() && k.space == "around" && k.front == front) o.push_back(&k); return o; }

// ---------- texturas (prep.js, texShader) ----------
inline sk_sp<SkShader> gradLin(SkPoint a, SkPoint b, std::vector<SkColor> cs, std::vector<float> pos, SkTileMode tm) {
  std::vector<SkColor4f> c4;
  for (auto c : cs) c4.push_back(SkColor4f::FromColor(c));
  SkPoint pts[] = {a, b};
  SkGradient g(SkGradient::Colors(SkSpan(c4), SkSpan(pos), tm), SkGradient::Interpolation::FromFlags(0));
  return SkShaders::LinearGradient(pts, g, nullptr);
}
template <typename F> sk_sp<SkShader> tileShader(double z, F draw) {
  const SkRect r = xywh(0, 0, z, z);
  SkPictureRecorder rec;
  SkRTreeFactory factory;
  draw(rec.beginRecording(r, &factory));
  return rec.finishRecordingAsPicture()->makeShader(SkTileMode::kRepeat, SkTileMode::kRepeat, SkFilterMode::kLinear, nullptr, &r);
}
inline Tex texShader(const std::string &tex, const std::string &hex, double a, double z, double bh) {
  auto &G = Global::get();
  char key[160];
  std::snprintf(key, sizeof key, "%s,%s,%.17g,%.17g,%.17g", tex.c_str(), hex.c_str(), a, z, tex == "stripes" || tex == "scan" ? bh : 0.0);
  {
    std::lock_guard<std::mutex> g(G.texMu);
    auto it = G.tex.find(key);
    if (it != G.tex.end()) return it->second;
  }
  const SkColor c = col(hex, a), clear = col(hex, 0);
  SkPaint fp;
  fp.setColor(c);
  fp.setAntiAlias(true);
  Tex out;
  if (tex == "dots") out.shader = tileShader(z, [&](SkCanvas *cv) { cv->drawCircle(static_cast<float>(z / 2), static_cast<float>(z / 2), static_cast<float>(z * 0.14 + 0.4), fp); });
  else if (tex == "grid") out.shader = tileShader(z, [&](SkCanvas *cv) { cv->drawRect(xywh(0, 0, z, 1), fp); cv->drawRect(xywh(0, 1, 1, z - 1), fp); });
  else if (tex == "checker") out.shader = tileShader(z, [&](SkCanvas *cv) { cv->drawRect(xywh(z / 2, 0, z / 2, z / 2), fp); cv->drawRect(xywh(0, z / 2, z / 2, z / 2), fp); });
  else if (tex == "lines") out.shader = tileShader(z, [&](SkCanvas *cv) { cv->drawRect(xywh(0, z - 1, z, 1), fp); });
  else if (tex == "stripes") {
    const double d = (z / 2) / M_SQRT2;
    out.shader = gradLin(pt(0, bh), pt(d, bh - d), {c, c, clear, clear}, {0, 0.5f, 0.5f, 1}, SkTileMode::kRepeat);
  } else if (tex == "scan") {
    const double q = std::max(2.0, z / 4);
    const float f = static_cast<float>(1 / q);
    out.shader = gradLin(pt(0, bh), pt(0, bh - q), {c, c, clear, clear}, {0, f, f, 1}, SkTileMode::kRepeat);
  } else if (tex == "grain") {
    const RGB q = hexOf(hex);
    const SkISize size = SkISize::Make(180, 180);
    out.shader = SkShaders::MakeFractalNoise(0.85, 0.85, 2, 0, &size);
    float m[20] = {0};
    m[4] = static_cast<float>(q.r / 255.0); m[9] = static_cast<float>(q.g / 255.0); m[14] = static_cast<float>(q.b / 255.0);
    m[15] = static_cast<float>(a * 2.2);
    out.cf = SkColorFilters::Matrix(m);
  }
  std::lock_guard<std::mutex> g(G.texMu);
  if (G.tex.size() > 500) G.tex.clear();
  G.tex[key] = out;
  return out;
}

// ---------- formas ----------
inline SkPath polygon(const std::vector<SkPoint> &p) { SkPathBuilder b; b.addPolygon(SkSpan(p), true); return b.snapshot(); }
inline SkPath rectPath(const SkRect &r) { SkPathBuilder b; b.addRect(r, SkPathDirection::kCW); return b.snapshot(); }
inline SkPath ovalPath(const SkRect &r) { SkPathBuilder b; b.addOval(r, SkPathDirection::kCW, 0); return b.snapshot(); }
inline SkPath polyPath(const std::string &sh, double x0, double y0, double w, double h) {
  std::vector<SkPoint> p;
  for (auto &[u, v] : Global::get().polyOf(sh)) p.push_back(pt(x0 + u * w, y0 + v * h));
  return polygon(p);
}
inline SkPath clipPathOf(const std::string &sh, double w, double h) {
  if (sh == "rect") return rectPath(xywh(0, 0, w, h));
  if (sh == "circle") return ovalPath(xywh(0, 0, w, h));
  return polyPath(sh, 0, 0, w, h);
}
inline SkPath softPolyPath(const std::string &sh, double w, double h, double soft, double RW, double RH, double bx, double by) {
  std::vector<SkPoint> p;
  for (auto &[u, v] : Global::get().polyOf(sh)) p.push_back(pt(soft + u * w, soft + v * h));
  const SkPath fill = polygon(p);
  SkPaint sp0;
  sp0.setStyle(SkPaint::kStroke_Style);
  sp0.setStrokeJoin(SkPaint::kRound_Join);
  sp0.setStrokeWidth(static_cast<float>(soft));
  SkPathBuilder sb;
  SkPath both = fill;
  if (skpathutils::FillPathWithPaint(fill, sp0, &sb)) if (auto r = ::Op(fill, sb.snapshot(), kUnion_SkPathOp)) both = *r;
  SkMatrix m;
  m.preTranslate(static_cast<float>(bx), static_cast<float>(by));
  m.preScale(static_cast<float>(RW), static_cast<float>(RH));
  SkPathBuilder out;
  out.addPath(both, m, SkPath::kAppend_AddPathMode);
  return out.snapshot();
}

// ---------- los elementos (prep.js, prepEl) ----------
struct Body {
  int t = 0; // snfeed::Kind (sin K_GROUP)
  SkRect box = SkRect::MakeEmpty();
  double bw = 0, bh = 0;
  std::string color; // el color del elemento, en hex
  std::string shape;
  int mode = 0; // 0 rect, 1 óvalo, 2 polígono
  bool soft = false, hasPath = false, hasBlur = false;
  sk_sp<SkShader> shader;
  sk_sp<SkColorFilter> cf;
  sk_sp<SkImage> img;
  SkRect dst = SkRect::MakeEmpty();
  SkPath path;
  double blur[2] = {0, 0};
  sk_sp<SkImageFilter> blurF;
  // texto
  std::shared_ptr<Para> para, paraFx, paraPlain;
  double px = 0, py = 0;
  std::string fx, textColor, fxColor;
};
struct El {
  int k = 0;
  double cx = 0, cy = 0, w = 0, h = 0, RW = 0, RH = 0;
  bool hasAnims = false, sub = false, hasBody = false, hasBounds = false, hasKclip = false;
  std::vector<Anim> anims;
  Body body;
  SkRect bounds = SkRect::MakeEmpty();
  std::shared_ptr<Para> letters;
  double lettersY = 0;
  SkPath kclip;
  std::vector<std::unique_ptr<El>> kids;
  bool has(int fx) const { for (auto &a : anims) if (a.fx == fx) return true; return false; }
};
using Assets = std::map<std::string, std::shared_ptr<Asset>>;
struct Ctx { const Style &s; const Layers &L; const Assets &assets; int count = 0, animated = 0; };
inline sk_sp<SkImage> imageOf(const Assets &A, const std::string &k) { auto it = A.find(k); return it == A.end() || !it->second ? nullptr : it->second->img; }

inline std::unique_ptr<El> prepEl(const Layer0 &l, double RW, double RH, Ctx &X) {
  const Style &s = X.s;
  auto Ep = std::make_unique<El>();
  El &E = *Ep;
  E.k = l.k; E.cx = l.x * RW; E.cy = l.y * RH; E.w = l.w * RW; E.h = l.h * RH; E.RW = RW; E.RH = RH; E.hasAnims = l.hasAnims; E.anims = l.anims;
  if (E.hasAnims) X.animated++;
  X.count++;
  const bool tx = l.k == snfeed::K_TEX || l.k == snfeed::K_IMAGE;
  if (l.k == snfeed::K_TEXT) {
    const TStyle &k = resolveTS(s, l.ts);
    const std::string &txt = l.txt(k.upper);
    Body &B = E.body;
    E.hasBody = true;
    B.t = snfeed::K_TEXT;
    B.para = para({{tstyle(k, s.accent, s.leading), txt}}, l.align, E.w);
    B.px = -E.w / 2;
    B.py = -E.h / 2 + (E.h - B.para->h) / 2;
    B.box = xywh(-E.w / 2, -E.h / 2, E.w, E.h);
    B.fx = k.fx; B.textColor = k.color; B.fxColor = k.fx == "soft" ? "#000000" : s.accent;
    if (k.fx != "none") {
      B.paraFx = para({{tstyle(k, s.accent, s.leading, L_FX), txt}}, l.align, E.w);
      B.paraPlain = para({{tstyle(k, s.accent, s.leading, L_LETTERS), txt}}, l.align, E.w);
    }
    E.hasBounds = true;
    E.bounds = xywh(-E.w / 2 - 0.3 * k.size, -E.h / 2 - 0.3 * k.size, E.w + 0.6 * k.size, E.h + 0.6 * k.size);
  } else if (l.k != snfeed::K_GROUP) {
    const bool ov = l.shape == "circle";
    const bool poly = l.shape != "rect" && l.shape != "circle";
    const double f = ov ? 1 + l.soft / ((l.w + l.h) / 4) : 1;
    const double bw = ov ? l.w * f * RW : (l.w + 2 * l.soft) * RW;
    const double bh = ov ? l.h * f * RH : (l.h + 2 * l.soft) * RH;
    Body &B = E.body;
    E.hasBody = true;
    B.t = l.k; B.box = xywh(-bw / 2, -bh / 2, bw, bh); B.bw = bw; B.bh = bh; B.color = l.color; B.shape = l.shape; B.mode = poly ? 2 : ov ? 1 : 0; B.soft = l.soft > 0;
    if (l.k == snfeed::K_TEX) { auto t = texShader(l.tex, l.color, l.alpha, jsRound(l.scale), bh); B.shader = t.shader; B.cf = t.cf; }
    if (l.k == snfeed::K_IMAGE) {
      B.img = imageOf(X.assets, l.src);
      if (B.img) {
        const double iw = B.img->width(), ih = B.img->height();
        const double k = l.fit == "contain" ? std::min(bw / iw, bh / ih) : std::max(bw / iw, bh / ih);
        B.dst = xywh((bw - iw * k) / 2, (bh - ih * k) / 2, iw * k, ih * k);
      }
    }
    const SkColor c = tx ? SK_ColorBLACK : col(l.color), c0 = tx ? SK_ColorTRANSPARENT : col(l.color, 0);
    if (poly) {
      B.hasPath = true;
      if (B.soft) {
        B.path = softPolyPath(l.shape, l.w, l.h, l.soft, RW, RH, -bw / 2, -bh / 2);
        B.hasBlur = true;
        B.blur[0] = (l.soft * RW) / 4; B.blur[1] = (l.soft * RH) / 4;
        B.blurF = SkImageFilters::Blur(static_cast<float>(B.blur[0]), static_cast<float>(B.blur[1]), SkTileMode::kDecal, nullptr);
      } else B.path = polyPath(l.shape, -bw / 2, -bh / 2, bw, bh);
    } else if (ov) {
      if (B.soft) {
        SkMatrix m;
        m.preScale(static_cast<float>(bw / 2), static_cast<float>(bh / 2));
        std::vector<SkColor4f> cs = {SkColor4f::FromColor(c), SkColor4f::FromColor(c), SkColor4f::FromColor(c0)};
        std::vector<float> pos = {0, static_cast<float>(1 / f), 1};
        SkGradient g(SkGradient::Colors(SkSpan(cs), SkSpan(pos), SkTileMode::kClamp), SkGradient::Interpolation::FromFlags(0));
        B.shader = SkShaders::RadialGradient({0, 0}, 1, g, &m);
      } else { B.hasPath = true; B.path = ovalPath(B.box); }
    } else if (B.soft) {
      const double ax = (l.soft * RW) / bw, ay = (l.soft * RH) / bh;
      auto gx = gradLin(pt(-bw / 2, 0), pt(bw / 2, 0), {c0, c, c, c0}, {0, static_cast<float>(ax), static_cast<float>(1 - ax), 1}, SkTileMode::kClamp);
      auto gy = gradLin(pt(0, -bh / 2), pt(0, bh / 2), {SK_ColorTRANSPARENT, SK_ColorBLACK, SK_ColorBLACK, SK_ColorTRANSPARENT}, {0, static_cast<float>(ay), static_cast<float>(1 - ay), 1}, SkTileMode::kClamp);
      B.shader = SkShaders::Blend(SkBlendMode::kDstIn, gx, gy);
    }
    const double pad = B.hasBlur ? 3 * std::max(B.blur[0], B.blur[1]) : 0;
    E.hasBounds = true;
    E.bounds = xywh(-bw / 2 - pad, -bh / 2 - pad, bw + 2 * pad, bh + 2 * pad);
  }
  for (auto *k : kidsOf(X.L, l)) E.kids.push_back(prepEl(*k, E.w, E.h, X));
  if (!E.kids.empty()) {
    if (l.k == snfeed::K_TEXT) {
      const TStyle &k = resolveTS(s, l.ts);
      E.letters = para({{tstyle(k, s.accent, s.leading, L_PLAIN), l.txt(k.upper)}}, l.align, E.w);
      E.lettersY = (E.h - E.letters->h) / 2;
      E.hasKclip = true;
      E.kclip = rectPath(xywh(0, 0, E.w, E.h));
    } else if (l.k != snfeed::K_GROUP) { E.hasKclip = true; E.kclip = clipPathOf(l.shape, E.w, E.h); }
  }
  E.sub = E.hasAnims;
  for (auto &k : E.kids) if (k->sub) E.sub = true;
  return Ep;
}

// ---------- lo que sobresale (prep.js, reach / overhang) ----------
struct Reach { bool ok = false; double l = 0, r = 0, t = 0, b = 0; };
inline Reach reach(const Layers &L, const Layer0 &l, double W, double H) {
  const double cx = l.x * W, cy = l.y * H;
  double hw, hh;
  if (l.k == snfeed::K_GROUP) {
    const double gw = l.w * W, gh = l.h * H, ox = cx - gw / 2, oy = cy - gh / 2;
    bool any = false;
    hw = -INFINITY; hh = -INFINITY;
    for (auto *k : kidsOf(L, l)) {
      const Reach b = reach(L, *k, gw, gh);
      if (!b.ok) continue;
      any = true;
      hw = std::max(hw, std::max(cx - (ox + b.l), ox + b.r - cx));
      hh = std::max(hh, std::max(cy - (oy + b.t), oy + b.b - cy));
    }
    if (!any) return {};
  } else if (l.shape == "circle" && l.k != snfeed::K_TEXT) {
    const double f = 1 + l.soft / ((l.w + l.h) / 4);
    hw = (l.w * f * W) / 2;
    hh = (l.h * f * H) / 2;
  } else {
    hw = (l.w / 2 + l.soft) * W;
    hh = (l.h / 2 + l.soft) * H;
  }
  double k = 1, up = 0, down = 0, side = 0;
  bool rot = false;
  for (auto &a : l.anims) {
    const double amt = a.amt;
    if (a.fx == A_FLOAT) { up += 0.15 * amt * H; down += 0.15 * amt * H; } else if (a.fx == A_SWAY) side += 0.15 * amt * W;
    else if (a.fx == A_ORBIT) { side += 0.12 * amt * W; up += 0.24 * amt * H; } else if (a.fx == A_PULSE || a.fx == A_STRETCH) k *= 1 + 0.3 * amt;
    else if (a.fx == A_ROCK || a.fx == A_SPIN) rot = true;
  }
  if (rot) { hw = std::hypot(hw, hh); hh = hw; }
  hw *= k;
  hh *= k;
  return {true, cx - hw - side, cx + hw + side, cy - hh - up, cy + hh + down};
}

// ---------- el contenido de la tarjeta (prep.js, prepContent) ----------
struct Item {
  enum T { PARA, AVATAR, GALLERY } t = PARA;
  std::shared_ptr<Para> p;
  double x = 0, y = 0, w = 0, h = 0, m = 0, r = 0, ix = 0, iy = 0, radius = 0;
  std::string mono;
  SkColor color = 0, accent = 0, dim = 0;
  std::shared_ptr<Asset> media;
  int mediaId = -1;
  bool hasClip = false, dots = false;
  SkPath clip;
  int n = 0;
};
struct Run { std::string t, tu, s, f; };
inline double prepContent(const J &post, const Style &s, double W, std::vector<Item> &items) {
  auto &G = Global::get();
  const double b = s.borderW, x0 = b + s.pad, cw = W - 2 * x0;
  double y = b + s.pad;
  const double hs = std::min(20.0, std::max(13.0, s.base.size * 0.8));
  const double av = 2.6 * hs;
  const std::string &nameFont = !s.nameFont.empty() && s.nameFont != "base" ? s.nameFont : s.base.font;
  auto name = para({{uiStyle(nameFont, hs, col(s.accent), true, 1.25), post.str("name")}}, "left", cw - av - 10);
  auto hd = para({{uiStyle("", 0.82 * hs, col(s.base.color, 0.62), false, 1.3), post.str("handle") + ", " + post.str("time")}}, "left", cw - av - 10);
  const double hh = std::max(av, name->h + hd->h);
  auto ini = para({{uiStyle("", 0.9 * hs, SK_ColorWHITE, true, 0), post.str("ini")}}, "center", av);
  {
    Item a;
    a.t = Item::AVATAR; a.x = x0 + av / 2; a.y = y + hh / 2; a.r = av / 2; a.color = col(s.accent); a.p = ini; a.iy = y + hh / 2 - ini->h / 2; a.ix = x0;
    items.push_back(std::move(a));
  }
  const double ty = y + (hh - name->h - hd->h) / 2;
  auto text = [&](std::shared_ptr<Para> p, double x, double yy, double w, const std::string &mono, double m) { Item a; a.p = std::move(p); a.x = x; a.y = yy; a.w = w; a.mono = mono; a.m = m; items.push_back(std::move(a)); };
  text(name, x0 + av + 10, ty, cw - av - 10, s.accent, 0);
  text(hd, x0 + av + 10, ty + name->h, cw - av - 10, s.base.color, 0);
  y += hh + 14;
  // el texto, con la galería después del párrafo número `at` (runs.js, galPos y splitRuns)
  std::vector<Run> runs;
  if (auto R = post.get("runs")) for (auto &r : R->a) runs.push_back({r.str("t"), r.get("tu") ? r.str("tu") : r.str("t"), r.str("s"), r.str("f")});
  const J *g = post.get("gallery");
  std::vector<std::vector<Run>> parts;
  if (g) {
    const double at = g->num("at");
    parts.resize(2);
    int nl = 0;
    bool after = at <= 0;
    auto put = [](std::vector<Run> &o, const Run &r, std::string t, std::string tu) {
      if (t.empty()) return;
      if (!o.empty() && o.back().s == r.s && o.back().f == r.f) { o.back().t += t; o.back().tu += tu; return; }
      o.push_back({std::move(t), std::move(tu), r.s, r.f});
    };
    for (auto &r : runs) {
      if (after) { put(parts[1], r, r.t, r.tu); continue; }
      size_t i = 0, u = 0;
      for (; !after;) {
        const size_t q = r.t.find('\n', i);
        if (q == std::string::npos) break;
        i = q + 1;
        u = r.tu.find('\n', u) + 1;
        if (++nl == at) after = true;
      }
      if (!after) { put(parts[0], r, r.t, r.tu); continue; }
      put(parts[0], r, r.t.substr(0, i), r.tu.substr(0, u));
      put(parts[1], r, r.t.substr(i), r.tu.substr(u));
    }
  } else parts.push_back(runs);
  for (size_t i = 0; i < parts.size(); i++) {
    std::vector<Piece> pieces;
    bool some = false;
    for (size_t j = 0; j < parts[i].size(); j++) {
      const Run &r = parts[i][j];
      TStyle k = r.s == "base" ? s.base : resolveTS(s, r.s);
      if (!r.f.empty() && G.font(r.f)) k.font = r.f;
      std::string t = k.upper ? r.tu : r.t;
      if (i == 1 && j == 0 && !t.empty() && t[0] == '\n') t.erase(0, 1);
      if (i == 0 && g && j + 1 == parts[i].size() && !t.empty() && t.back() == '\n') t.pop_back();
      if (!t.empty()) some = true;
      pieces.push_back({tstyle(k, s.accent, s.leading), std::move(t)});
    }
    if (some) {
      auto p = para(pieces, s.align, cw);
      text(p, x0, y, cw, "", std::ceil(s.base.size * 1.2));
      y += p->h;
    }
    if (i == 0 && g) {
      const J *its = g->get("items");
      const double gw = s.galWide ? W - 2 * b : cw;
      double ratio;
      if (s.galRatio == "orig") { double ar = its && !its->a.empty() ? its->a[0].num("ar", 1) : 1; if (ar == 0) ar = 1; ratio = std::min(2.0, std::max(9.0 / 16, ar)); }
      else ratio = G.ratio.at(s.galRatio);
      const double gh = gw / ratio;
      y += 12;
      Item a;
      a.t = Item::GALLERY; a.x = s.galWide ? b : x0; a.y = y; a.w = gw; a.h = gh;
      a.n = its ? static_cast<int>(its->a.size()) : 0;
      if (auto m = post.get("media")) if (a.n) a.mediaId = static_cast<int>(m->num(its->a[0].str("id").c_str(), -1));
      if (a.mediaId >= 0) { std::lock_guard<std::mutex> lk(G.mu); auto it = G.assets.find(a.mediaId); if (it != G.assets.end()) a.media = it->second; }
      if (s.galShape != "rect") { a.hasClip = true; a.clip = clipPathOf(s.galShape, gw, gh); }
      a.radius = s.galRadius; a.dots = s.galDots == "dots"; a.accent = col(s.accent); a.dim = col(s.base.color, 0.3);
      items.push_back(std::move(a));
      y += gh + 12;
    }
  }
  y += 14;
  char ft[96];
  std::snprintf(ft, sizeof ft, "💬 %.0f     ↻ %.0f     ♡ %.0f", post.num("comments"), post.num("quotes"), post.num("likes"));
  auto foot = para({{uiStyle("", 14, col(s.base.color, 0.7), false, 0), ft}}, "left", cw);
  text(foot, x0, y + (30 - foot->h) / 2, cw, "", 0);
  y += 30;
  return y + s.pad + b;
}

// ---------- el marco (prep.js, prepFrame) ----------
struct Frame {
  SkRRect card;
  struct Sh { SkRRect rr; double blur; SkColor c; RGB rgb; };
  std::vector<Sh> shadows;
  bool border = false, round = false;
  struct Ln { SkRRect rr; double width; };
  std::vector<Ln> lines;
  SkColor bcolor = 0;
  RGB brgb;
  std::vector<float> dash;
};
inline Frame prepFrame(const Style &s, double W, double H) {
  auto rr = [](double x, double y, double w, double h, double r) { const float q = static_cast<float>(std::max(0.0, r)); return SkRRect::MakeRectXY(xywh(x, y, w, h), q, q); };
  Frame F;
  F.card = rr(0, 0, W, H, s.radius);
  auto sh = [&](double dx, double dy, double blur, double spread, SkColor c, RGB k) { F.shadows.push_back({rr(-spread + dx, -spread + dy, W + 2 * spread, H + 2 * spread, s.radius + spread), blur / 2, c, k}); };
  const RGB ac = hexOf(s.accent);
  if (s.shadow == "soft") { sh(0, 14, 34, -12, rgba(0, 0, 0, 0.45), {}); sh(0, 2, 6, 0, rgba(0, 0, 0, 0.12), {}); }
  if (s.shadow == "hard") sh(6, 6, 0, 0, col(s.accent), ac);
  if (s.shadow == "glow") { sh(0, 0, 0, 1, col(s.accent, 0.6), ac); sh(0, 0, 28, 0, col(s.accent, 0.55), ac); }
  const double b = s.borderW;
  if (b != 0) {
    F.border = true;
    auto mk = [&](double inset, double width) { F.lines.push_back({rr(inset, inset, W - 2 * inset, H - 2 * inset, s.radius - inset), width}); };
    if (s.borderStyle == "double") { mk(b / 6, b / 3); mk(b - b / 6, b / 3); } else mk(b / 2, b);
    F.bcolor = col(s.borderColor);
    F.brgb = hexOf(s.borderColor);
    if (s.borderStyle == "dashed") F.dash = {static_cast<float>(b * 2), static_cast<float>(b)};
    if (s.borderStyle == "dotted") { F.dash = {0.001f, static_cast<float>(b * 2)}; F.round = true; }
  }
  return F;
}

// ---------- el Fondo (prep.js, prepF, y atlas.js, buildFondo) ----------
struct FNode {
  int k = 0;
  std::string color, tex, src, text, font, fx, textColor, shape;
  double x = 0, y = 0, w = 0, h = 0, soft = 0, alpha = 1, size = 0, RW = 0, RH = 0, bw = 0, bh = 0, blur = 0;
  const Pts *pts = nullptr;
  std::vector<Anim> anims;
  sk_sp<SkImage> img;
  sk_sp<SkShader> shader;
  sk_sp<SkColorFilter> cf;
  sk_sp<SkImageFilter> bf;
  std::shared_ptr<Para> para;
  std::vector<std::unique_ptr<FNode>> kids;
  bool has(int fx) const { for (auto &a : anims) if (a.fx == fx) return true; return false; }
};
inline std::unique_ptr<FNode> prepF(const Layer0 &l, const Style &s, const Layers &L, const Assets &A, double RW, double RH) {
  auto Fp = std::make_unique<FNode>();
  FNode &f = *Fp;
  f.k = l.k; f.color = l.color; f.alpha = l.alpha; f.tex = l.tex; f.x = l.x; f.y = l.y; f.w = l.w; f.h = l.h; f.soft = l.soft;
  f.shape = l.k == snfeed::K_TEXT || l.shape.empty() ? "rect" : l.shape;
  f.pts = &Global::get().ptsOf(f.shape);
  f.anims = l.anims;
  f.RW = RW; f.RH = RH;
  for (auto *k : kidsOf(L, l)) f.kids.push_back(prepF(*k, s, L, A, l.w * RW, l.h * RH));
  if (l.k == snfeed::K_IMAGE) { f.img = imageOf(A, l.src); f.src = l.src; }
  if (l.k == snfeed::K_TEX) { auto t = texShader(l.tex, l.color, l.alpha, jsRound(l.scale), (l.h + l.soft) * RH); f.shader = t.shader; f.cf = t.cf; }
  if (l.k == snfeed::K_TEXT) {
    const TStyle &k = resolveTS(s, l.ts);
    f.text = l.text; f.font = k.font; f.size = k.size; f.fx = k.fx; f.textColor = k.color;
    f.para = para({{tstyle(k, s.accent, s.leading), l.txt(k.upper)}}, l.align, l.w * RW);
  }
  return Fp;
}

// ---------- las cajas ----------
struct Spr {
  double lx = 0, ly = 0, lw = 0, lh = 0, kx = 0, ky = 0;
  bool a8 = false, blur = false;
  RGB rgb;
  enum F { BODY, PARA, EL, KIDS, LETTERS, KCLIP, SHADOWS, BORDER, CONTENT, FONDO, MERGED } f = BODY;
  const El *E = nullptr;
  std::vector<const El *> run; // MERGED: los elementos que van juntos, en su orden
  double ox = 0, oy = 0; // MERGED: el centro del nodo con el que se mueven
  int w = 0; // PARA: 0 entero, 1 el efecto, 2 las letras
  const Item *it = nullptr;
  const FNode *fd = nullptr;
  bool mask() const { return f == KCLIP || f == LETTERS; }
  // (decimosexta prueba) las que pueden tener malla interior: las figuras desenfocadas, las imágenes y lo junto
  bool core() const { return f == MERGED || (f == BODY && E && (E->body.t == snfeed::K_FIG || E->body.t == snfeed::K_IMAGE)); }
};
struct Px { int w = 0, h = 0; bool a8 = false; };
constexpr int TILE = 256, INNER = 254, PAGE = snfeed::PAGE, GAP = 2;
inline Px pxSize(const Spr &s, double q) {
  double kx = s.kx * q, ky = s.ky * q;
  double w = std::max(1.0, std::ceil(s.lw * kx)), h = std::max(1.0, std::ceil(s.lh * ky));
  const double lim = PAGE - 4 - 2 * GAP;
  if (w > lim || h > lim) {
    const double f = std::min(lim / w, lim / h);
    kx *= f;
    ky *= f;
    w = std::max(1.0, std::ceil(s.lw * kx));
    h = std::max(1.0, std::ceil(s.lh * ky));
  }
  return {static_cast<int>(w), static_cast<int>(h), s.a8};
}

// ---------- la plantilla de una parte (arm3.js, template; atlas.js, MaxRects sin girar) ----------
struct R4 { int x, y, w, h; };
struct Rects {
  std::vector<R4> fr;
  bool find(int w, int h, R4 &best, int &bs, int &bl) const {
    bool hit = false;
    for (auto &f : fr) {
      if (w > f.w || h > f.h) continue;
      const int a = f.w - w, b = f.h - h, ss = std::min(a, b), ls = std::max(a, b);
      if (!hit || ss < bs || (ss == bs && ls < bl)) { hit = true; best = {f.x, f.y, w, h}; bs = ss; bl = ls; }
    }
    return hit;
  }
  void place(const R4 &r) {
    std::vector<R4> keep, add, add2, out;
    for (auto &f : fr) {
      if (r.x >= f.x + f.w || r.x + r.w <= f.x || r.y >= f.y + f.h || r.y + r.h <= f.y) { keep.push_back(f); continue; }
      if (r.x > f.x) add.push_back({f.x, f.y, r.x - f.x, f.h});
      if (r.x + r.w < f.x + f.w) add.push_back({r.x + r.w, f.y, f.x + f.w - r.x - r.w, f.h});
      if (r.y > f.y) add.push_back({f.x, f.y, f.w, r.y - f.y});
      if (r.y + r.h < f.y + f.h) add.push_back({f.x, r.y + r.h, f.w, f.y + f.h - r.y - r.h});
    }
    auto inside = [](const R4 &a, const R4 &b) { return a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h; };
    for (size_t i = 0; i < add.size(); i++) {
      bool o = false;
      for (size_t j = 0; j < keep.size() && !o; j++) if (inside(add[i], keep[j])) o = true;
      for (size_t j = 0; j < add.size() && !o; j++) if (j != i && inside(add[i], add[j]) && (!inside(add[j], add[i]) || j < i)) o = true;
      if (!o) add2.push_back(add[i]);
    }
    for (auto &k : keep) {
      bool o = false;
      for (size_t i = 0; i < add2.size() && !o; i++) if (inside(k, add2[i])) o = true;
      if (!o) out.push_back(k);
    }
    out.insert(out.end(), add2.begin(), add2.end());
    fr = std::move(out);
  }
};
struct TBox { int k; Px size; int q; bool mask; };
// (las cuentas en enteros: [nA8, nRgba, mosaicosA8, mosaicosRgba, pxA8, pxRgba, bloques, cajas, { clase, tw, th }…,
//  { k, w, h, clase, q, pedazos, { bloque, número, ox, oy, sx, sy, sw, sh, propio }… }…], que lee arm3.js)
struct Tpl { std::vector<int32_t> v; int tiles[2] = {0, 0}; };
inline Tpl tplOf(const std::vector<TBox> &list) {
  struct Pc { int b, t, ox, oy, sx, sy, sw, sh, own; };
  std::vector<std::vector<Pc>> pcs(list.size());
  int n[2] = {0, 0}, tiles[2] = {0, 0}, px[2] = {0, 0};
  std::vector<std::array<int, 3>> blocks;
  struct Rest { int box, pc, kind; };
  std::vector<Rest> rests;
  for (size_t i = 0; i < list.size(); i++) {
    const auto &b = list[i];
    const int w = b.size.w, h = b.size.h, kind = b.size.a8 ? 0 : 1;
    px[kind] += w * h;
    if (b.mask && (w > INNER || h > INNER)) {
      const int tw = (w + 2 + TILE - 1) / TILE, th = (h + 2 + TILE - 1) / TILE;
      pcs[i].push_back({1, static_cast<int>(blocks.size()), 1, 1, 0, 0, w, h, 0});
      blocks.push_back({kind, tw, th});
      tiles[kind] += tw * th;
      continue;
    }
    for (int y = 0; y < h; y += INNER) for (int x = 0; x < w; x += INNER) {
      Pc p{0, -1, 1, 1, x, y, std::min(INNER, w - x), std::min(INNER, h - y), 0};
      if (p.sw == INNER && p.sh == INNER) { p.own = 1; p.t = n[kind]++; } else rests.push_back({static_cast<int>(i), static_cast<int>(pcs[i].size()), kind});
      pcs[i].push_back(p);
    }
  }
  std::stable_sort(rests.begin(), rests.end(), [&](const Rest &a, const Rest &b) {
    const Pc &p = pcs[a.box][a.pc], &q = pcs[b.box][b.pc];
    const int m = std::max(p.sw, p.sh), k = std::max(q.sw, q.sh);
    return m != k ? m > k : p.sw * p.sh > q.sw * q.sh;
  });
  struct Bin { Rects m; int t; };
  std::vector<Bin> bins[2];
  for (auto &r : rests) {
    Pc &p = pcs[r.box][r.pc];
    int bi = -1, ss = 0, ls = 0;
    R4 best{};
    auto &B = bins[r.kind];
    for (size_t i = 0; i < B.size(); i++) {
      R4 q{};
      int s = 0, l = 0;
      if (B[i].m.find(p.sw + 2, p.sh + 2, q, s, l) && (bi < 0 || s < ss || (s == ss && l < ls))) { best = q; ss = s; ls = l; bi = static_cast<int>(i); }
    }
    if (bi < 0) {
      B.push_back({Rects{{{0, 0, TILE, TILE}}}, n[r.kind]++});
      bi = static_cast<int>(B.size()) - 1;
      B[bi].m.find(p.sw + 2, p.sh + 2, best, ss, ls);
    }
    B[bi].m.place(best);
    p.t = B[bi].t;
    p.ox = best.x + 1;
    p.oy = best.y + 1;
  }
  Tpl T;
  for (int k = 0; k < 2; k++) T.tiles[k] = tiles[k] + n[k];
  auto &v = T.v;
  v = {n[0], n[1], T.tiles[0], T.tiles[1], px[0], px[1], static_cast<int32_t>(blocks.size()), static_cast<int32_t>(list.size())};
  for (auto &b : blocks) v.insert(v.end(), b.begin(), b.end());
  for (size_t i = 0; i < list.size(); i++) {
    const auto &b = list[i];
    v.insert(v.end(), {b.k, b.size.w, b.size.h, b.size.a8 ? 0 : 1, b.q, static_cast<int32_t>(pcs[i].size())});
    for (auto &p : pcs[i]) v.insert(v.end(), {p.b, p.t, p.ox, p.oy, p.sx, p.sy, p.sw, p.sh, p.own});
  }
  return T;
}

// ---------- lo preparado ----------
struct Cost { double json = 0, txt = 0, el = 0, prog = 0, fondo = 0, tpl = 0, cpu = 0, wall = 0; int c0 = -1, c1 = -1; };
struct Prepped {
  Style s;
  double W = 0, H = 0, dpr = 1;
  Assets assets;
  std::vector<std::unique_ptr<El>> behind, post, front;
  std::vector<Item> items;
  Frame frame;
  std::vector<std::unique_ptr<FNode>> fondo;
  int count = 0, animated = 0;
  double ovTop = 0, ovBottom = 0;
  // el programa
  std::vector<double> N, A, ops;
  std::vector<Spr> S;
  std::shared_ptr<snfeed::Prog> base; // (sin las cajas: gen, SPR, q y BX se ponen al publicar)
  std::vector<uint8_t> hasDraft;
  Tpl tplD, tplF;
  int level = 0;
  Cost cost;
};

// ---------- el programa (atlas.js, buildProgram) ----------
constexpr double PER = 2.5;
struct Builder {
  Prepped &P;
  bool merge = false; // lo quieto y lo que se mueve igual, junto
  std::vector<snfeed::Obj> objs;
  std::unordered_map<const El *, int> nodeOf;
  int node(const El &E, int par) {
    const int i = static_cast<int>(P.N.size() / snfeed::NS), off = static_cast<int>(P.A.size() / 5);
    for (auto &a : E.anims) P.A.insert(P.A.end(), {static_cast<double>(a.fx), static_cast<double>(a.by), a.amt, a.per, a.cyc});
    nodeOf[&E] = i;
    int flags = E.k == snfeed::K_GROUP ? 1 : 0;
    if (E.has(A_BLINK)) for (auto &k : E.kids) if (k->sub) { flags |= 2; break; }
    P.N.insert(P.N.end(), {static_cast<double>(par), E.cx, E.cy, E.w, E.h, E.RW, E.RH, static_cast<double>(off), static_cast<double>(E.anims.size()), static_cast<double>(flags)});
    return i;
  }
  int objRect(double x, double y, double w, double h) { snfeed::Obj o; o.t = 1; o.r = xywh(x, y, w, h); objs.push_back(std::move(o)); return static_cast<int>(objs.size()) - 1; }
  void op(double code, double a = 0, double b = 0, double c = 0, double d = 0, double e = 0, double f = 0, double g = 0) { P.ops.insert(P.ops.end(), {code, a, b, c, d, e, f, g}); }
  int spr(Spr s) { P.S.push_back(std::move(s)); return static_cast<int>(P.S.size()) - 1; }
  void quad(int n, int s, int part, int hue = 0) {
    const Spr &q = P.S[s];
    op(snfeed::QUAD, s, n, q.a8 ? q.rgb.r : 255, q.a8 ? q.rgb.g : 255, q.a8 ? q.rgb.b : 255, part, hue);
  }
  static bool grows(const std::vector<Anim> &L) { for (auto &a : L) if (a.fx == A_PULSE || a.fx == A_STRETCH) return true; return false; }
  double sharpK(const std::vector<Anim> &L) const { return P.dpr * (P.dpr < 2 && grows(L) ? 1.3 : 1); }
  static Spr at(const SkRect &r, double k, bool a8, RGB c, Spr::F f, const El *E, int w = 0) {
    Spr s;
    s.lx = r.x(); s.ly = r.y(); s.lw = r.width(); s.lh = r.height(); s.kx = k; s.ky = k; s.a8 = a8; s.rgb = c; s.f = f; s.E = E; s.w = w;
    return s;
  }
  void body(const El &E, int n, int part) {
    if (!E.hasBody) return;
    const Body &B = E.body;
    const double dpr = P.dpr, k = sharpK(E.anims);
    if (B.t == snfeed::K_FIG) {
      if (!B.soft) {
        snfeed::Obj o;
        o.t = 0;
        for (auto &[u, v] : Global::get().polyOf(B.mode == 1 ? "circle" : B.mode == 0 ? "rect" : B.shape)) o.pts.push_back(pt(u, v));
        o.bw = static_cast<float>(B.bw); o.bh = static_cast<float>(B.bh);
        objs.push_back(std::move(o));
        const RGB c = hexOf(B.color);
        op(snfeed::TRI, static_cast<double>(objs.size() - 1), n, c.r, c.g, c.b, part);
        return;
      }
      double kx, ky;
      if (B.hasBlur) { kx = PER / B.blur[0]; ky = PER / B.blur[1]; } else { kx = 6 / std::max(0.5, (B.bw - E.w) / 2); ky = 6 / std::max(0.5, (B.bh - E.h) / 2); }
      const double ex = B.hasBlur ? std::max(B.blur[0], B.blur[1]) : 0;
      Spr s = at(E.bounds, k, true, hexOf(B.color), Spr::BODY, &E);
      s.lx -= ex; s.ly -= ex; s.lw += 2 * ex; s.lh += 2 * ex; s.kx = std::min(dpr, kx); s.ky = std::min(dpr, ky); s.blur = true;
      quad(n, spr(s), part);
      return;
    }
    if (B.t == snfeed::K_TEX) { quad(n, spr(at(E.bounds, k, true, hexOf(B.color), Spr::BODY, &E)), part); return; }
    if (B.t == snfeed::K_IMAGE) { quad(n, spr(at(E.bounds, k, false, {}, Spr::BODY, &E)), part); return; }
    if (B.fx.empty() || B.fx == "none") quad(n, spr(at(B.box, k, true, hexOf(B.textColor), Spr::PARA, &E, 0)), part);
    else if (E.has(A_BLINK)) quad(n, spr(at(B.box, k, false, {}, Spr::PARA, &E, 0)), part);
    else {
      quad(n, spr(at(B.box, k, true, hexOf(B.fxColor), Spr::PARA, &E, 1)), part);
      quad(n, spr(at(B.box, k, true, hexOf(B.textColor), Spr::PARA, &E, 2)), part);
    }
  }
  struct Bx { bool ok = false; double x = 0, y = 0, w = 0, h = 0; };
  static Bx U(const Bx &a, const Bx &b) {
    if (!a.ok) return b;
    if (!b.ok) return a;
    const double x = std::min(a.x, b.x), y = std::min(a.y, b.y);
    return {true, x, y, std::max(a.x + a.w, b.x + b.w) - x, std::max(a.y + a.h, b.y + b.h) - y};
  }
  static Bx sb(const El &E) {
    Bx r;
    if (E.hasBounds) r = {true, E.bounds.x(), E.bounds.y(), E.bounds.width(), E.bounds.height()};
    if (E.kids.empty()) return r;
    if (E.k != snfeed::K_GROUP) return U(r, {true, -E.w / 2, -E.h / 2, E.w, E.h});
    for (auto &k : E.kids) { const Bx b = sb(*k); if (b.ok) r = U(r, {true, b.x + k->cx - E.w / 2, b.y + k->cy - E.h / 2, b.w, b.h}); }
    return r;
  }
  int sprBx(const Bx &b, double k, Spr::F f, const El &E, bool a8 = false) {
    Spr s;
    s.lx = b.x; s.ly = b.y; s.lw = b.w; s.lh = b.h; s.kx = k; s.ky = k; s.a8 = a8; if (a8) s.rgb = {255, 255, 255}; s.f = f; s.E = &E;
    return spr(s);
  }
  // (atlas.js, moveKey) cómo se mueve un elemento: sus animaciones, sin importar el orden; false: no se junta con nada
  static bool moveKey(const El &E, std::vector<std::array<double, 5>> &key) {
    key.clear();
    for (auto &k : E.kids) if (k->sub) return false;
    if (E.kids.empty() && E.hasBody && E.body.t == snfeed::K_FIG && E.body.soft) return false;
    if (E.anims.empty()) return true;
    if (E.has(A_BLINK) || E.has(A_RAINBOW)) return false;
    for (auto &a : E.anims) key.push_back({static_cast<double>(a.fx), static_cast<double>(a.by), a.amt, a.per, a.cyc});
    std::sort(key.begin(), key.end());
    return true;
  }
  // (atlas.js, sameRun) hasta dónde llega la tanda que empieza en i: los que se mueven igual (y, si giran o escalan, con
  // el mismo centro)
  static size_t sameRun(const std::vector<std::unique_ptr<El>> &L, size_t i) {
    std::vector<std::array<double, 5>> key, other;
    const El &A = *L[i];
    size_t j = i + 1;
    if (!moveKey(A, key)) return j;
    const bool centro = A.has(A_ROCK) || A.has(A_SPIN) || A.has(A_PULSE) || A.has(A_STRETCH);
    while (j < L.size() && moveKey(*L[j], other) && other == key && (!centro || (std::abs(L[j]->cx - A.cx) < 0.01 && std::abs(L[j]->cy - A.cy) < 0.01))) j++;
    return j;
  }
  // (atlas.js, emitList) una lista de hermanos: los seguidos quietos o que se mueven igual, en una sola caja a color si se superponen
  void list(const std::vector<std::unique_ptr<El>> &L, int par, int part) {
    for (size_t i = 0; i < L.size();) {
      const size_t j = merge ? sameRun(L, i) : i + 1;
      if (j - i >= 2) {
        double sum = 0, x0 = INFINITY, y0 = INFINITY, x1 = -INFINITY, y1 = -INFINITY;
        for (size_t q = i; q < j; q++) {
          const El &E = *L[q];
          const Bx b = sb(E);
          if (!b.ok) continue;
          sum += b.w * b.h;
          x0 = std::min(x0, E.cx + b.x);
          y0 = std::min(y0, E.cy + b.y);
          x1 = std::max(x1, E.cx + b.x + b.w);
          y1 = std::max(y1, E.cy + b.y + b.h);
        }
        if (x1 > x0 && (x1 - x0) * (y1 - y0) < sum) {
          const El &A = *L[i];
          const bool mueve = !A.anims.empty();
          Spr s;
          s.f = Spr::MERGED;
          // (la caja junta se mueve con el nodo del primero, así que se mide desde su centro; quieta, no necesita nodo)
          s.ox = mueve ? A.cx : 0; s.oy = mueve ? A.cy : 0;
          s.lx = x0 - s.ox; s.ly = y0 - s.oy; s.lw = x1 - x0; s.lh = y1 - y0; s.kx = s.ky = sharpK(A.anims);
          for (size_t q = i; q < j; q++) s.run.push_back(L[q].get());
          // (quieta, se ubica con la caja del contenedor o con el post)
          if (mueve) { const int n = node(A, par); quad(n, spr(std::move(s)), part); }
          else op(par >= 0 ? snfeed::QUAD_BOX : snfeed::QUAD, spr(std::move(s)), par, 255, 255, 255, part, par >= 0 ? 1 : 0);
          i = j;
          continue;
        }
      }
      el(*L[i], par, part);
      i++;
    }
  }
  void el(const El &E, int par, int part) {
    const int n = node(E, par);
    bool sub = false;
    for (auto &k : E.kids) if (k->sub) sub = true;
    const double k = sharpK(E.anims);
    const Bx own{true, -E.w / 2, -E.h / 2, E.w, E.h};
    const bool group = E.k == snfeed::K_GROUP;
    if (!sub) {
      if (E.kids.empty()) { body(E, n, part); return; }
      if (group) { const Bx b = sb(E); if (b.ok) quad(n, sprBx(b, k, Spr::EL, E), part, 1); return; }
      if (E.has(A_RAINBOW)) { body(E, n, part); quad(n, sprBx(own, k, Spr::KIDS, E), part, 1); return; }
      quad(n, sprBx(sb(E), k, Spr::EL, E), part);
      return;
    }
    const bool layer = static_cast<int>(P.N[n * snfeed::NS + 9]) & 2;
    int lb = 0;
    const bool clips = !group && (E.hasKclip || E.letters);
    if (layer && clips) { const Bx b = sb(E); lb = objRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4) + 1; }
    if (layer) op(snfeed::LAYER, lb, n);
    if (clips) {
      body(E, n, part);
      const int ms = sprBx(own, k, E.letters ? Spr::LETTERS : Spr::KCLIP, E, true);
      op(snfeed::MCLIP_BEGIN, ms, n, E.letters ? 1 : 0);
      list(E.kids, n, part);
      op(snfeed::MCLIP_END);
    } else list(E.kids, n, part); // (un grupo: sin recorte)
    if (layer) op(snfeed::POP);
  }
  void markLow() {
    auto &O = P.ops;
    std::vector<double> out;
    int depth = 0;
    auto isBlur = [&](size_t o) { return static_cast<int>(O[o]) == snfeed::QUAD && P.S[static_cast<int>(O[o + 1])].blur && P.S[static_cast<int>(O[o + 1])].a8; };
    size_t i = 0;
    while (i < O.size()) {
      const int code = static_cast<int>(O[i]);
      if (code == snfeed::MCLIP_BEGIN) depth++;
      if (code == snfeed::MCLIP_END) depth--;
      if (!depth && isBlur(i)) {
        size_t j = i;
        double den = 0, sum = 0, x0 = INFINITY, y0 = INFINITY, x1 = -INFINITY, y1 = -INFINITY;
        while (j < O.size() && isBlur(j)) {
          const Spr &q = P.S[static_cast<int>(O[j + 1])];
          den = std::max(den, std::max(q.kx, q.ky));
          double cx = 0, cy = 0;
          for (int m = static_cast<int>(O[j + 2]); m >= 0; m = static_cast<int>(P.N[m * snfeed::NS])) {
            cx += P.N[m * snfeed::NS + 1];
            cy += P.N[m * snfeed::NS + 2];
            const int pp = static_cast<int>(P.N[m * snfeed::NS]);
            if (pp >= 0) { cx -= P.N[pp * snfeed::NS + 3] / 2; cy -= P.N[pp * snfeed::NS + 4] / 2; }
          }
          const double a = cx + q.lx, b = cy + q.ly, c = cx + q.lx + q.lw, d = cy + q.ly + q.lh;
          sum += (c - a) * (d - b);
          x0 = std::min(x0, a); y0 = std::min(y0, b); x1 = std::max(x1, c); y1 = std::max(y1, d);
          j += OPS;
        }
        den = std::max(den, P.dpr / 4);
        const bool low = j - i >= 2 * OPS && den <= P.dpr / 2 && sum >= 1.3 * (x1 - x0) * (y1 - y0);
        if (low) out.insert(out.end(), {static_cast<double>(snfeed::LOW_BEGIN), den, 0, 0, 0, 0, 0, 0});
        out.insert(out.end(), O.begin() + i, O.begin() + j);
        if (low) out.insert(out.end(), {static_cast<double>(snfeed::LOW_END), 0, 0, 0, 0, 0, 0, 0});
        i = j;
        continue;
      }
      out.insert(out.end(), O.begin() + i, O.begin() + i + OPS);
      i += OPS;
    }
    O = std::move(out);
  }
  void card(Spr::F f, RGB c, double out, double inset) {
    const double W = P.W, H = P.H, rr = std::max(0.0, P.s.radius), t = out + std::max(inset, rr), dpr = P.dpr;
    const double q[4][4] = {{-out, -out, W + 2 * out, t}, {-out, H - std::max(inset, rr), W + 2 * out, t}, {-out, -out + t, t, H + 2 * out - 2 * t}, {W - std::max(inset, rr), -out + t, t, H + 2 * out - 2 * t}};
    for (auto &r : q) {
      if (!(r[2] > 0 && r[3] > 0)) continue;
      Spr s;
      s.lx = r[0]; s.ly = r[1]; s.lw = r[2]; s.lh = r[3]; s.kx = dpr; s.ky = dpr; s.a8 = true; s.rgb = c; s.f = f;
      quad(-1, spr(s), 0);
    }
  }
  void program(bool low, bool occl) {
    const Frame &F = P.frame;
    const std::string &bl = P.s.borderLayer;
    auto border = [&]() { card(Spr::BORDER, F.brgb, 2, P.s.borderW + 2); };
    list(P.behind, -1, 1);
    if (!F.shadows.empty()) card(Spr::SHADOWS, F.shadows[0].rgb, 60, 2);
    if (F.border && bl == "under") border();
    if (!P.post.empty()) {
      snfeed::Obj o;
      o.t = 2; o.rr = F.card; o.r = F.card.rect();
      objs.push_back(std::move(o));
      op(snfeed::CLIP_RRECT, static_cast<double>(objs.size() - 1), -1);
      list(P.post, -1, 0);
      op(snfeed::POP);
    }
    if (F.border && bl == "over") border();
    for (auto &it : P.items) {
      Spr s;
      if (it.t == Item::PARA) { s.lx = it.x - it.m; s.ly = it.y - it.m; s.lw = it.w + 2 * it.m; s.lh = it.p->h + 2 * it.m; if (!it.mono.empty()) { s.a8 = true; s.rgb = hexOf(it.mono); } }
      else if (it.t == Item::AVATAR) { s.lx = it.x - it.r - 1; s.ly = it.y - it.r - 1; s.lw = 2 * it.r + 2; s.lh = 2 * it.r + 2; }
      else { s.lx = it.x; s.ly = it.y; s.lw = it.w; s.lh = it.h + (it.dots && it.n > 1 ? 14 : 0); }
      s.kx = s.ky = P.dpr; s.f = Spr::CONTENT; s.it = &it;
      quad(-1, spr(s), 0);
    }
    list(P.front, -1, 1);
    if (F.border && bl == "top") border();
    if (low) markLow();
    auto &B = *P.base;
    if (!occl) return;
    double best = 0;
    for (auto &Ep : P.post) {
      const El &E = *Ep;
      if (E.k != snfeed::K_FIG || E.sub || E.body.mode != 0) continue;
      const double x0 = std::max(0.0, E.cx - E.w / 2), y0 = std::max(0.0, E.cy - E.h / 2), x1 = std::min(P.W, E.cx + E.w / 2), y1 = std::min(P.H, E.cy + E.h / 2);
      const double a = (x1 - x0) * (y1 - y0);
      if (x1 > x0 && y1 > y0 && a > best) {
        best = a;
        B.hasOpaque = true;
        B.oq[0] = static_cast<float>(x0); B.oq[1] = static_cast<float>(y0); B.oq[2] = static_cast<float>(x1 - x0); B.oq[3] = static_cast<float>(y1 - y0);
        B.oq[4] = static_cast<float>(std::max(0.0, P.s.radius));
        const auto on = nodeOf.find(&E); // (junto con otros: sin nodo propio)
        B.oqNode = on == nodeOf.end() ? -1 : on->second;
      }
    }
    if (best < 0.3 * P.W * P.H) { B.hasOpaque = false; for (auto &q : B.oq) q = 0; B.oqNode = -1; }
  }
  // atlas.js, buildFondo, y feedc.js, packFEl
  snfeed::FEl fondo(FNode &f, double RW, double RH) {
    snfeed::FEl o;
    for (auto &k : f.kids) o.kids.push_back(fondo(*k, f.w * RW, f.h * RH));
    o.k = f.k;
    o.ck = f.k == snfeed::K_TEX ? "x:" + f.tex : f.k == snfeed::K_IMAGE ? "i:" + f.src : f.k == snfeed::K_TEXT ? "t:" + f.font + "\x01" + f.text : "";
    o.shape = Global::get().shapeOf(f.shape);
    o.x = static_cast<float>(f.x); o.y = static_cast<float>(f.y); o.w = static_cast<float>(f.w); o.h = static_cast<float>(f.h); o.soft = static_cast<float>(f.soft);
    o.RW = static_cast<float>(RW); o.RH = static_cast<float>(RH); o.alpha = static_cast<float>(f.alpha); o.size = static_cast<float>(f.size);
    for (auto &a : f.anims) o.anims.insert(o.anims.end(), {static_cast<double>(a.fx), static_cast<double>(a.by), a.amt, a.per, a.cyc});
    for (auto &[u, v] : *f.pts) o.pts.push_back(pt(u, v));
    auto setC = [&](const std::string &c) { const RGB q = hexOf(c); o.rgb[0] = static_cast<float>(q.r); o.rgb[1] = static_cast<float>(q.g); o.rgb[2] = static_cast<float>(q.b); };
    setC(f.color);
    if (!f.kids.empty() && f.k != snfeed::K_GROUP) {
      const double kw = f.w * RW, kh = f.h * RH;
      o.hasKclip = true;
      if (f.k == snfeed::K_TEXT) o.kclip = rectPath(xywh(0, 0, kw, kh));
      else { std::vector<SkPoint> p; for (auto &[u, v] : *f.pts) p.push_back(pt(u * kw, v * kh)); o.kclip = polygon(p); }
    }
    if (f.k == snfeed::K_GROUP) return o;
    const double pad = f.k == snfeed::K_TEXT ? 0 : f.soft, bw = (f.w + pad) * RW, bh = (f.h + pad) * RH;
    f.bw = bw; f.bh = bh;
    o.bw = static_cast<float>(bw); o.bh = static_cast<float>(bh);
    const double k = sharpK(f.anims), dpr = P.dpr;
    Spr s;
    s.f = Spr::FONDO; s.fd = &f;
    if (f.k == snfeed::K_FIG) {
      if (f.soft <= 0.001) { o.tri = true; return o; }
      const double blur = (f.soft * (RW + RH)) / 8;
      f.blur = blur;
      f.bf = SkImageFilters::Blur(static_cast<float>(blur), static_cast<float>(blur), SkTileMode::kDecal, nullptr);
      o.blurEl = true;
      s.lx = -bw / 2 - 4 * blur; s.ly = -bh / 2 - 4 * blur; s.lw = bw + 8 * blur; s.lh = bh + 8 * blur;
      s.kx = s.ky = std::min(dpr, PER / blur); s.a8 = true; s.rgb = hexOf(f.color); s.blur = true;
      o.sp = spr(s);
      return o;
    }
    s.a8 = f.k == snfeed::K_TEX || (f.k == snfeed::K_TEXT && (f.fx.empty() || f.fx == "none"));
    const std::string &c = f.k == snfeed::K_TEX ? f.color : f.textColor;
    s.lx = -bw / 2; s.ly = -bh / 2; s.lw = bw; s.lh = bh; s.kx = s.ky = k;
    if (s.a8) { s.rgb = hexOf(c); setC(c); }
    o.sp = spr(s);
    return o;
  }
};

struct Args { double W = 0, vw = 0, vh = 0, dpr = 1; double totA8 = 0, totRgba = 0; bool low = false, occl = false, merge = false; };
constexpr double EDGE = 40, DRAFT = 0.25, SCALES[4] = {1, 0.75, 0.5, 0.35};
inline std::shared_ptr<Prepped> run(const std::string &json, const Args &a) {
  auto &G = Global::get();
  const auto w0 = snfeed::Clock::now();
  auto Pp = std::make_shared<Prepped>();
  Prepped &P = *Pp;
  P.cost.c0 = sched_getcpu();
  const double c0 = snmesh::threadCpuMs();
  t_txt = 0;
  const J post = parse(json);
  const J *st = post.get("s");
  if (!st) throw std::runtime_error("prepcpp: un post sin estilo");
  P.s = readStyle(*st);
  if (auto as = post.get("assets")) for (auto &x : as->o) if (x.second.t == J::NUM) { std::lock_guard<std::mutex> g(G.mu); auto it = G.assets.find(static_cast<int>(x.second.n)); if (it != G.assets.end()) P.assets[x.first] = it->second; }
  const double c1 = snmesh::threadCpuMs();
  P.W = a.W; P.dpr = a.dpr;
  P.H = prepContent(post, P.s, a.W, P.items);
  const Layers L = resolveKeep(P.s.layers, P.W, P.H, 0, 0);
  double top = 0, bottom = 0;
  for (bool fr : {false, true}) for (auto *l : aroundOf(L, fr)) {
    const Reach b = reach(L, *l, P.W, P.H);
    if (!b.ok) continue;
    top = std::max(top, -b.t);
    bottom = std::max(bottom, b.b - P.H);
  }
  Ctx X{P.s, L, P.assets};
  for (auto *l : aroundOf(L, false)) P.behind.push_back(prepEl(*l, P.W, P.H, X));
  for (auto *l : roots(L, "post")) P.post.push_back(prepEl(*l, P.W, P.H, X));
  for (auto *l : aroundOf(L, true)) P.front.push_back(prepEl(*l, P.W, P.H, X));
  P.count = X.count; P.animated = X.animated;
  P.ovTop = std::ceil(top) + EDGE; P.ovBottom = std::ceil(bottom) + EDGE;
  P.frame = prepFrame(P.s, P.W, P.H);
  const double c2 = snmesh::threadCpuMs();
  const double txt = t_txt;
  P.base = std::make_shared<snfeed::Prog>();
  Builder B{P};
  B.merge = a.merge;
  B.program(a.low, a.occl);
  const double c3 = snmesh::threadCpuMs();
  const Layers LF = resolveKeep(P.s.layers, 0, 0, a.vw, a.vh);
  for (auto *l : roots(LF, "feed")) P.fondo.push_back(prepF(*l, P.s, LF, P.assets, a.vw, a.vh));
  for (auto &f : P.fondo) P.base->fondo.push_back(B.fondo(*f, a.vw, a.vh));
  auto &Q = *P.base;
  Q.W = static_cast<float>(P.W); Q.H = static_cast<float>(P.H); Q.tilt = static_cast<float>(P.s.tilt); Q.ovTop = static_cast<float>(P.ovTop); Q.ovBottom = static_cast<float>(P.ovBottom);
  Q.N.assign(P.N.begin(), P.N.end());
  Q.A = P.A;
  Q.ops.assign(P.ops.begin(), P.ops.end());
  Q.objs = std::move(B.objs);
  const double c4 = snmesh::threadCpuMs();
  // las plantillas (arm3.js, prep)
  const int n = static_cast<int>(P.S.size());
  std::vector<TBox> dl;
  for (int k = 0; k < n; k++) {
    const Px s = pxSize(P.S[k], 1);
    const bool d = !P.S[k].blur && s.w * s.h > 64;
    P.hasDraft.push_back(d);
    dl.push_back({k, d ? pxSize(P.S[k], DRAFT) : s, d ? 1 : 0, P.S[k].mask()});
  }
  P.tplD = tplOf(dl);
  for (P.level = 0; P.level < 4; P.level++) {
    std::vector<TBox> fl;
    for (int k = 0; k < n; k++) if (P.hasDraft[k]) fl.push_back({k, pxSize(P.S[k], SCALES[P.level]), P.level ? 2 + P.level : 0, P.S[k].mask()});
    P.tplF = tplOf(fl);
    if (P.tplF.tiles[0] <= a.totA8 / 3 && P.tplF.tiles[1] <= a.totRgba / 3) break;
  }
  P.level = std::min(P.level, 3);
  const double c5 = snmesh::threadCpuMs();
  P.cost.json = c1 - c0; P.cost.txt = t_txt; P.cost.el = c2 - c1 - txt; P.cost.prog = c3 - c2; P.cost.fondo = c4 - c3 - (t_txt - txt); P.cost.tpl = c5 - c4; P.cost.cpu = c5 - c0;
  P.cost.c1 = sched_getcpu();
  P.cost.wall = snfeed::msSince(w0);
  return Pp;
}

// ---------- dibujar una caja (draw.js y raster.js, drawSprite) ----------
// Lo de adentro de una caja está quieto: sin animaciones, con opacidad 1 y sin girar el tono.
inline SkPaint aa() { SkPaint p; p.setAntiAlias(true); return p; }
inline const SkSamplingOptions &linear() { static const SkSamplingOptions s{SkFilterMode::kLinear, SkMipmapMode::kLinear}; return s; }
inline void drawImage(SkCanvas *c, const sk_sp<SkImage> &im, const SkRect &dst, const SkSamplingOptions &so, const SkPaint &p) {
  c->drawImageRect(im.get(), xywh(0, 0, im->width(), im->height()), dst, so, &p, SkCanvas::kStrict_SrcRectConstraint);
}
inline void content(SkCanvas *c, const Body &B, SkPaint &p) {
  c->save();
  c->translate(static_cast<float>(-B.bw / 2), static_cast<float>(-B.bh / 2));
  const SkRect r = xywh(0, 0, B.bw, B.bh);
  if (B.t == snfeed::K_TEX) {
    if (B.shader) { p.setShader(B.shader); c->drawRect(r, p); }
  } else if (B.img) {
    c->clipRect(r, SkClipOp::kIntersect, true);
    drawImage(c, B.img, B.dst, linear(), p);
  } else {
    p.setColor(rgba(127, 127, 127, 0.35));
    c->drawRect(r, p);
  }
  c->restore();
}
inline void drawPara(SkCanvas *c, const Body &B, Para &q) {
  c->save();
  c->clipRect(B.box, SkClipOp::kIntersect, true);
  q.paint(c, B.px, B.py);
  c->restore();
}
inline void drawBody(SkCanvas *c, const El &E) {
  if (!E.hasBody) return;
  const Body &B = E.body;
  if (B.t == snfeed::K_TEXT) { drawPara(c, B, *B.para); return; }
  if (B.t == snfeed::K_FIG) {
    SkPaint p = aa();
    if (B.shader) p.setShader(B.shader); else p.setColor(col(B.color));
    if (B.mode == 2) { if (B.blurF) p.setImageFilter(B.blurF); c->drawPath(B.path, p); }
    else if (B.mode == 1 && !B.soft) c->drawPath(B.path, p);
    else c->drawRect(B.box, p);
    return;
  }
  SkPaint cp = aa();
  if (B.cf) cp.setColorFilter(B.cf);
  if (!B.soft) {
    c->save();
    if (B.hasPath) c->clipPath(B.path, SkClipOp::kIntersect, true);
    content(c, B, cp);
    c->restore();
    return;
  }
  const SkPaint lp = aa();
  c->saveLayer(&E.bounds, &lp);
  content(c, B, cp);
  SkPaint mp = aa();
  mp.setBlendMode(SkBlendMode::kDstIn);
  if (B.mode == 2) { mp.setColor(SK_ColorBLACK); mp.setImageFilter(B.blurF); c->drawPath(B.path, mp); }
  else { mp.setShader(B.shader); c->drawRect(B.box, mp); }
  c->restore();
}
inline void drawEl(SkCanvas *c, const El &E, bool atOrigin);
inline void drawKids(SkCanvas *c, const El &E, bool plain) {
  c->save();
  c->translate(static_cast<float>(-E.w / 2), static_cast<float>(-E.h / 2));
  if (E.hasKclip) c->clipPath(E.kclip, SkClipOp::kIntersect, true);
  const SkRect box = xywh(0, 0, E.w, E.h);
  const SkPaint lp = aa();
  if (E.letters) c->saveLayer(&box, plain ? nullptr : &lp);
  for (auto &k : E.kids) drawEl(c, *k, false);
  if (E.letters) {
    SkPaint mp;
    mp.setAntiAlias(!plain);
    mp.setBlendMode(SkBlendMode::kDstIn);
    c->saveLayer(&box, &mp);
    E.letters->paint(c, 0, E.lettersY);
    c->restore();
    c->restore();
  }
  c->restore();
}
inline void drawEl(SkCanvas *c, const El &E, bool atOrigin) {
  c->save();
  c->translate(atOrigin ? 0 : static_cast<float>(E.cx), atOrigin ? 0 : static_cast<float>(E.cy));
  drawBody(c, E);
  if (!E.kids.empty()) drawKids(c, E, false);
  c->restore();
}
// las fotos de ejemplo (SVG): un dibujo por hilo (al dibujarlo se le cambia el tamaño)
inline sk_sp<SkSVGDOM> svgOf(int id, const Asset &A) {
  thread_local std::unordered_map<int, sk_sp<SkSVGDOM>> cache;
  auto it = cache.find(id);
  if (it != cache.end()) return it->second;
  auto stream = SkMemoryStream::MakeDirect(A.svg.data(), A.svg.size());
  SkSVGDOM::Builder b;
  auto base = RNSkia::SVGAssetProvider::Make({}, skresources::ImageDecodeStrategy::kPreDecode);
  auto prov = skresources::DataURIResourceProviderProxy::Make(std::move(base), skresources::ImageDecodeStrategy::kPreDecode, nullptr);
  prov->ref(); // (como en JsiSkSVGFactory.h)
  b.setResourceProvider(prov);
  auto dom = b.make(*stream);
  cache[id] = dom;
  return dom;
}
inline void drawItem(SkCanvas *c, const Item &it) {
  if (it.t == Item::PARA) { it.p->paint(c, it.x, it.y); return; }
  if (it.t == Item::AVATAR) {
    SkPaint p = aa();
    p.setColor(it.color);
    c->drawCircle(static_cast<float>(it.x), static_cast<float>(it.y), static_cast<float>(it.r), p);
    it.p->paint(c, it.ix, it.iy);
    return;
  }
  const SkRect r = xywh(0, 0, it.w, it.h);
  c->save();
  c->translate(static_cast<float>(it.x), static_cast<float>(it.y));
  if (it.hasClip) c->clipPath(it.clip, SkClipOp::kIntersect, true);
  else c->clipRRect(SkRRect::MakeRectXY(r, static_cast<float>(it.radius), static_cast<float>(it.radius)), SkClipOp::kIntersect, true);
  sk_sp<SkSVGDOM> svg = it.media && !it.media->svg.empty() ? svgOf(it.mediaId, *it.media) : nullptr;
  if (svg) {
    c->save();
    c->scale(static_cast<float>(it.w / 400), static_cast<float>(it.h / 500));
    svg->setContainerSize(SkSize::Make(400, 500));
    svg->render(c);
    c->restore();
  } else if (it.media && it.media->img) drawImage(c, it.media->img, r, SkSamplingOptions(), aa());
  else { SkPaint p = aa(); p.setColor(rgba(127, 127, 127, 0.35)); c->drawRect(r, p); }
  c->restore();
  if (it.dots && it.n > 1) for (int k = 0; k < it.n; k++) {
    SkPaint p = aa();
    p.setColor(k == 0 ? it.accent : it.dim);
    c->drawCircle(static_cast<float>(it.x + it.w / 2 + (k - (it.n - 1) / 2.0) * 12), static_cast<float>(it.y + it.h + 8), 3, p);
  }
}
inline void drawFondo(SkCanvas *c, const FNode &f) {
  const double x0 = -f.bw / 2, y0 = -f.bh / 2;
  const SkRect box = xywh(x0, y0, f.bw, f.bh);
  if (f.k == snfeed::K_TEXT) {
    c->save();
    c->clipRect(box, SkClipOp::kIntersect, true);
    c->translate(static_cast<float>(x0), static_cast<float>(y0 + (f.bh - f.para->h) / 2));
    f.para->paint(c, 0, 0);
    c->restore();
    return;
  }
  std::vector<SkPoint> pts;
  for (auto &[u, v] : *f.pts) pts.push_back(pt(x0 + u * f.bw, y0 + v * f.bh));
  const SkPath path = polygon(pts);
  SkPaint p = aa();
  if (f.k == snfeed::K_FIG) {
    p.setColor(col(f.color));
    if (f.bf) p.setImageFilter(f.bf);
    c->drawPath(path, p);
    return;
  }
  c->save();
  c->clipPath(path, SkClipOp::kIntersect, true);
  if (f.k == snfeed::K_TEX && f.shader) {
    if (f.cf) p.setColorFilter(f.cf);
    p.setAlphaf(1);
    p.setShader(f.shader);
    c->translate(static_cast<float>(x0), static_cast<float>(y0));
    c->drawRect(xywh(0, 0, f.bw, f.bh), p);
  } else if (f.k == snfeed::K_IMAGE && f.img) drawImage(c, f.img, box, linear(), p);
  else if (f.k == snfeed::K_IMAGE) { p.setColor(rgba(127, 127, 127, 0.35)); c->drawRect(box, p); }
  c->restore();
}
inline void drawSprite(SkCanvas *c, const Prepped &P, const Spr &s) {
  switch (s.f) {
    case Spr::BODY: drawBody(c, *s.E); break;
    case Spr::PARA: { const Body &B = s.E->body; drawPara(c, B, s.w == 0 ? *B.para : s.w == 1 ? *B.paraFx : *B.paraPlain); break; }
    case Spr::EL: drawEl(c, *s.E, true); break;
    case Spr::KIDS: drawKids(c, *s.E, true); break;
    case Spr::MERGED: c->translate(static_cast<float>(-s.ox), static_cast<float>(-s.oy)); for (auto *E : s.run) drawEl(c, *E, false); break;
    case Spr::LETTERS: c->translate(static_cast<float>(-s.E->w / 2), static_cast<float>(-s.E->h / 2)); s.E->letters->paint(c, 0, s.E->lettersY); break;
    case Spr::KCLIP: {
      SkPaint p = aa();
      p.setColor(SK_ColorWHITE);
      c->translate(static_cast<float>(-s.E->w / 2), static_cast<float>(-s.E->h / 2));
      c->drawPath(s.E->kclip, p);
      break;
    }
    case Spr::SHADOWS: case Spr::BORDER: {
      const Frame &F = P.frame;
      c->save();
      c->clipRect(xywh(s.lx, s.ly, s.lw, s.lh), SkClipOp::kIntersect, false);
      if (s.f == Spr::SHADOWS) {
        c->save();
        c->clipRRect(F.card, SkClipOp::kDifference, true);
        for (auto &h : F.shadows) {
          SkPaint p = aa();
          p.setColor(h.c);
          if (h.blur > 0) p.setMaskFilter(SkMaskFilter::MakeBlur(kNormal_SkBlurStyle, static_cast<float>(h.blur), true));
          c->drawRRect(h.rr, p);
        }
        c->restore();
      } else for (auto &l : F.lines) {
        SkPaint p = aa();
        p.setStyle(SkPaint::kStroke_Style);
        p.setColor(F.bcolor);
        p.setStrokeWidth(static_cast<float>(l.width));
        if (!F.dash.empty()) p.setPathEffect(SkDashPathEffect::Make(SkSpan(F.dash), 0));
        if (F.round) p.setStrokeCap(SkPaint::kRound_Cap);
        c->drawRRect(l.rr, p);
      }
      c->restore();
      break;
    }
    case Spr::CONTENT: drawItem(c, *s.it); break;
    case Spr::FONDO: drawFondo(c, *s.fd); break;
  }
}
// una caja, en la superficie de este hilo (arriba a la izquierda, recortada a su tamaño)
inline sk_sp<SkSurface> drawBox(const Prepped &P, int k, int w, int h) {
  thread_local sk_sp<SkSurface> surf;
  if (!surf) surf = SkSurfaces::Raster(SkImageInfo::MakeN32Premul(2048, 2048));
  if (!surf || w > 2048 || h > 2048) return nullptr;
  const Spr &s = P.S[k];
  SkCanvas *c = surf->getCanvas();
  c->save();
  c->clipRect(xywh(0, 0, w, h), SkClipOp::kIntersect, false);
  c->drawColor(SK_ColorTRANSPARENT, SkBlendMode::kSrc);
  c->scale(static_cast<float>(w / s.lw), static_cast<float>(h / s.lh));
  c->translate(static_cast<float>(-s.lx), static_cast<float>(-s.ly));
  drawSprite(c, P, s);
  c->restore();
  return surf;
}

// ---------- para comparar con JavaScript (check14.js) ----------
inline void put(std::string &o, double v) { char b[40]; if (std::isfinite(v)) std::snprintf(b, sizeof b, "%.17g,", v); else std::snprintf(b, sizeof b, "null,"); o += b; }
template <typename V> void putArr(std::string &o, const char *k, const V &v) { o += "\""; o += k; o += "\":["; for (auto x : v) put(o, static_cast<double>(x)); if (o.back() == ',') o.pop_back(); o += "],"; }
inline std::string quote(const std::string &s) { std::string o = "\""; char b[8]; for (unsigned char c : s) { if (c == '"' || c == '\\') { o += '\\'; o += static_cast<char>(c); } else if (c < 32) { std::snprintf(b, sizeof b, "\\u%04x", c); o += b; } else o += static_cast<char>(c); } return o + "\""; }
inline std::string svgPath(const SkPath &p) { return std::string(SkParsePath::ToSVGString(p).c_str()); }
inline void dumpF(std::string &o, const snfeed::FEl &f) {
  o += "{\"ck\":" + quote(f.ck) + ",";
  putArr(o, "n", std::vector<double>{static_cast<double>(f.k), static_cast<double>(f.shape), f.x, f.y, f.w, f.h, f.soft, f.op, f.RW, f.RH, f.bw, f.bh, f.alpha, f.size, f.rgb[0], f.rgb[1], f.rgb[2], static_cast<double>(f.sp), f.tri ? 1.0 : 0.0, f.blurEl ? 1.0 : 0.0});
  putArr(o, "anims", f.anims);
  std::vector<double> p;
  for (auto &q : f.pts) { p.push_back(q.fX); p.push_back(q.fY); }
  putArr(o, "pts", p);
  o += "\"clip\":" + (f.hasKclip ? quote(svgPath(f.kclip)) : std::string("null")) + ",\"kids\":[";
  for (size_t i = 0; i < f.kids.size(); i++) { if (i) o += ","; dumpF(o, f.kids[i]); }
  o += "]}";
}
inline std::string dump(const Prepped &P) {
  const auto &B = *P.base;
  std::string o = "{";
  putArr(o, "m", std::vector<double>{P.W, P.H, B.tilt, P.ovTop, P.ovBottom, static_cast<double>(P.count), static_cast<double>(P.animated), static_cast<double>(P.level), B.hasOpaque ? 1.0 : 0.0, B.oq[0], B.oq[1], B.oq[2], B.oq[3], B.oq[4], static_cast<double>(B.oqNode)});
  putArr(o, "N", P.N); putArr(o, "A", P.A); putArr(o, "ops", P.ops);
  std::vector<double> s;
  for (auto &x : P.S) for (double v : {x.lx, x.ly, x.lw, x.lh, x.kx, x.ky, x.a8 ? 1.0 : 0.0, x.blur ? 1.0 : 0.0, x.mask() ? 1.0 : 0.0}) s.push_back(v);
  putArr(o, "S", s); putArr(o, "tD", P.tplD.v); putArr(o, "tF", P.tplF.v);
  o += "\"objs\":[";
  for (size_t i = 0; i < B.objs.size(); i++) {
    const auto &q = B.objs[i];
    std::vector<double> v{static_cast<double>(q.t), q.bw, q.bh, q.r.x(), q.r.y(), q.r.width(), q.r.height(), q.t == 2 ? q.rr.getSimpleRadii().fX : 0.0};
    for (auto &p : q.pts) { v.push_back(p.fX); v.push_back(p.fY); }
    if (i) o += ",";
    o += "[";
    for (double x : v) put(o, x);
    o.back() = ']';
  }
  o += "],\"fondo\":[";
  for (size_t i = 0; i < B.fondo.size(); i++) { if (i) o += ","; dumpF(o, B.fondo[i]); }
  return o + "]}";
}
struct Buf : public facebook::jsi::MutableBuffer {
  std::vector<uint8_t> v;
  Buf(const void *p, size_t n) : v(n) { if (n) std::memcpy(v.data(), p, n); }
  size_t size() const override { return v.size(); }
  uint8_t *data() override { return v.data(); }
};
} // namespace snprep
#pragma clang fp contract(on)
