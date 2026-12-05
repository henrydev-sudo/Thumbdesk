// thumbdesk-cutout: lifts the subject of a photo with the Vision framework that ships with
// macOS 14 and later. On-device, no network, no key.
//
//   thumbdesk-cutout <input image> <output png>
//
// Writes a PNG of the input's size where everything but the subject is transparent.
// Exit codes: 0 done, 2 wrong arguments, 3 this macOS is too old, 4 unreadable input,
// 5 no subject found, 6 any other failure. Built by scripts/mac/thumbdesk.sh with swiftc.
import CoreImage
import Foundation
import Vision

func stop(_ code: Int32, _ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(code)
}

let arguments = CommandLine.arguments
guard arguments.count == 3 else { stop(2, "usage: thumbdesk-cutout <input image> <output png>") }
guard #available(macOS 14.0, *) else { stop(3, "subject lifting needs macOS 14 or later") }

let input = URL(fileURLWithPath: arguments[1])
let output = URL(fileURLWithPath: arguments[2])
guard let source = CIImage(contentsOf: input, options: [.applyOrientationProperty: true]) else {
  stop(4, "cannot read the input image")
}

let request = VNGenerateForegroundInstanceMaskRequest()
let handler = VNImageRequestHandler(ciImage: source, options: [:])
do {
  try handler.perform([request])
  guard let result = request.results?.first, !result.allInstances.isEmpty else { stop(5, "no subject found") }
  let buffer = try result.generateMaskedImage(ofInstances: result.allInstances, from: handler, croppedToInstancesExtent: false)
  let cut = CIImage(cvPixelBuffer: buffer)
  guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { stop(6, "no sRGB colour space") }
  try CIContext().writePNGRepresentation(of: cut, to: output, format: .RGBA8, colorSpace: space)
} catch {
  stop(6, "cut-out failed: \(error.localizedDescription)")
}
