// Erzeugt die Kurzschrift-Karte als PDF.
//
//   swift scripts/karte-pdf.swift
//
// Liest docs/kurzschrift-karte.html, setzt die Namen aus data/personen.json ein
// (die Namen bleiben so aus dem Repo heraus) und schreibt nach druck/:
//   kurzschrift-karte-a6.pdf        Vorder- und Rückseite, je DIN A6
//   kurzschrift-karte-a4-4fach.pdf  4 Karten pro A4-Bogen, für Duplexdruck (lange Kante)

import AppKit
import PDFKit
import WebKit

let a6 = CGSize(width: 297.64, height: 419.53)
let a4 = CGSize(width: 595.28, height: 841.89)
let wurzel = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let vorlage = wurzel.appendingPathComponent("docs/kurzschrift-karte.html")
let personenDatei = wurzel.appendingPathComponent("data/personen.json")
let ziel = wurzel.appendingPathComponent("druck")

func namen() -> String {
  guard let daten = try? Data(contentsOf: personenDatei),
        let liste = try? JSONSerialization.jsonObject(with: daten) as? [[String: Any]] else {
    return "Namen siehe App"
  }
  let aktive = liste.filter { ($0["aktiv"] as? Bool ?? true) && ($0["aktiv"] as? Int ?? 1) != 0 }
  return aktive.compactMap { $0["name"] as? String }
    .map { $0.replacingOccurrences(of: "<", with: "&lt;") }
    .joined(separator: " · ")
}

final class Renderer: NSObject, WKNavigationDelegate {
  let web = WKWebView(frame: CGRect(x: 0, y: 0, width: a6.width, height: a6.height * 2))
  var seiten: [Data] = []

  func start() throws {
    var html = try String(contentsOf: vorlage, encoding: .utf8)
    html = html.replacingOccurrences(of: "<!--PERSONEN-->", with: namen())
    web.navigationDelegate = self
    web.loadHTMLString(html, baseURL: vorlage.deletingLastPathComponent())
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    // kurz warten, bis Schriften gesetzt sind
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.seite(0) }
  }

  func seite(_ i: Int) {
    if i == 2 { fertig(); return }
    let konf = WKPDFConfiguration()
    konf.rect = CGRect(x: 0, y: a6.height * CGFloat(i), width: a6.width, height: a6.height)
    web.createPDF(configuration: konf) { ergebnis in
      switch ergebnis {
      case .success(let daten):
        self.seiten.append(daten)
        self.seite(i + 1)
      case .failure(let fehler):
        print("Fehler beim Rendern: \(fehler)")
        exit(1)
      }
    }
  }

  func fertig() {
    do {
      try FileManager.default.createDirectory(at: ziel, withIntermediateDirectories: true)
      let a6Datei = ziel.appendingPathComponent("kurzschrift-karte-a6.pdf")
      let a4Datei = ziel.appendingPathComponent("kurzschrift-karte-a4-4fach.pdf")

      let dok = PDFDocument()
      for (i, d) in seiten.enumerated() {
        guard let s = PDFDocument(data: d)?.page(at: 0) else { throw NSError(domain: "karte", code: 1) }
        dok.insert(s, at: i)
      }
      dok.write(to: a6Datei)

      var box = CGRect(origin: .zero, size: a4)
      guard let ctx = CGContext(a4Datei as CFURL, mediaBox: &box, nil) else { throw NSError(domain: "karte", code: 2) }
      // Quelle ist die geschriebene A6-Datei: deren Seiten haben einheitliche Boxen,
      // die Rohdaten von createPDF für Seite 2 nicht.
      guard let a6Pdf = CGPDFDocument(a6Datei as CFURL) else { throw NSError(domain: "karte", code: 4) }
      for nr in 1...a6Pdf.numberOfPages {
        ctx.beginPDFPage(nil)
        let zelleH = a4.height / 2
        for (x, y) in [(0.0, zelleH), (a6.width, zelleH), (0.0, 0.0), (a6.width, 0.0)] {
          guard let s = a6Pdf.page(at: nr) else { throw NSError(domain: "karte", code: 3) }
          let q = s.getBoxRect(.mediaBox)
          ctx.saveGState()
          ctx.translateBy(x: x, y: y + (zelleH - a6.height) / 2)
          ctx.scaleBy(x: a6.width / q.width, y: a6.height / q.height)
          ctx.translateBy(x: -q.minX, y: -q.minY)
          ctx.drawPDFPage(s)
          ctx.restoreGState()
        }
        // Schnittlinien
        ctx.setStrokeColor(gray: 0.7, alpha: 1)
        ctx.setLineWidth(0.3)
        ctx.move(to: CGPoint(x: a4.width / 2, y: 0)); ctx.addLine(to: CGPoint(x: a4.width / 2, y: a4.height))
        ctx.move(to: CGPoint(x: 0, y: zelleH)); ctx.addLine(to: CGPoint(x: a4.width, y: zelleH))
        ctx.strokePath()
        ctx.endPDFPage()
      }
      ctx.closePDF()
      print("geschrieben: \(a6Datei.path)")
      print("geschrieben: \(a4Datei.path)")
      exit(0)
    } catch {
      print("Fehler: \(error)")
      exit(1)
    }
  }
}

let app = NSApplication.shared
let renderer = Renderer()
do { try renderer.start() } catch { print("Fehler: \(error)"); exit(1) }
DispatchQueue.main.asyncAfter(deadline: .now() + 30) { print("Zeitüberschreitung"); exit(1) }
app.run()
