// Draws Virk's app icon (an empty browser window with two sliders) into an .iconset folder.
// usage: swift tools/make-icon.swift build/icon.iconset
import AppKit

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "build/icon.iconset"
try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)

func c(_ hex: UInt32, _ a: CGFloat = 1) -> NSColor {
  NSColor(srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a)
}

func draw(_ px: Int) -> NSBitmapImageRep {
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
                             hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  let s = CGFloat(px) / 1024
  func R(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> NSRect { NSRect(x: x * s, y: y * s, width: w * s, height: h * s) }

  // body: soft system grey
  let body = NSBezierPath(roundedRect: R(100, 100, 824, 824), xRadius: 185 * s, yRadius: 185 * s)
  NSGradient(starting: c(0xF4F4F6), ending: c(0xD5D5DA))!.draw(in: body, angle: -90)
  c(0xB8B8BE).setStroke(); body.lineWidth = 3 * s; body.stroke()

  // window card with shadow
  let shadow = NSShadow()
  shadow.shadowColor = c(0x000000, 0.22); shadow.shadowBlurRadius = 30 * s; shadow.shadowOffset = NSSize(width: 0, height: -10 * s)
  NSGraphicsContext.saveGraphicsState(); shadow.set()
  let card = NSBezierPath(roundedRect: R(200, 230, 624, 540), xRadius: 46 * s, yRadius: 46 * s)
  c(0xFFFFFF).setFill(); card.fill()
  NSGraphicsContext.restoreGraphicsState()

  // title bar strip
  NSGraphicsContext.saveGraphicsState()
  card.addClip()
  c(0xE9E9EC).setFill(); NSBezierPath(rect: R(200, 676, 624, 94)).fill()
  c(0xD2D2D7).setFill(); NSBezierPath(rect: R(200, 674, 624, 3)).fill()
  NSGraphicsContext.restoreGraphicsState()
  for (i, col) in [c(0xFF5F57), c(0xFEBC2E), c(0x28C840)].enumerated() {
    col.setFill(); NSBezierPath(ovalIn: R(246 + CGFloat(i) * 46, 707, 30, 30)).fill()
  }
  let field = NSBezierPath(roundedRect: R(420, 702, 340, 40), xRadius: 20 * s, yRadius: 20 * s)
  c(0xFFFFFF).setFill(); field.fill()

  // two sliders in the empty page: "you set it up"
  for (y, knob) in [(CGFloat(520), CGFloat(610)), (CGFloat(380), CGFloat(430))] {
    let track = NSBezierPath(roundedRect: R(290, y - 9, 444, 18), xRadius: 9 * s, yRadius: 9 * s)
    c(0xE3E3E8).setFill(); track.fill()
    let fill = NSBezierPath(roundedRect: R(290, y - 9, knob - 290, 18), xRadius: 9 * s, yRadius: 9 * s)
    c(0x0A84FF).setFill(); fill.fill()
    NSGraphicsContext.saveGraphicsState()
    let ks = NSShadow(); ks.shadowColor = c(0x000000, 0.25); ks.shadowBlurRadius = 8 * s; ks.shadowOffset = NSSize(width: 0, height: -3 * s); ks.set()
    c(0xFFFFFF).setFill(); NSBezierPath(ovalIn: R(knob - 34, y - 34, 68, 68)).fill()
    NSGraphicsContext.restoreGraphicsState()
    c(0xD0D0D5).setStroke(); let k = NSBezierPath(ovalIn: R(knob - 34, y - 34, 68, 68)); k.lineWidth = 2 * s; k.stroke()
  }

  NSGraphicsContext.restoreGraphicsState()
  return rep
}

for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128), ("128x128@2x", 256),
                   ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
  let data = draw(px).representation(using: .png, properties: [:])!
  try! data.write(to: URL(fileURLWithPath: "\(out)/icon_\(name).png"))
}
print("icon -> \(out)")
