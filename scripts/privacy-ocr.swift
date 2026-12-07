// 给 scripts/privacy-check.py 用：用 macOS 自带的 Vision 识别图片里的中英文，每张图的文字打印到标准输出。
import Vision; import AppKit
for p in CommandLine.arguments.dropFirst() {
  guard let img = NSImage(contentsOfFile: p), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { print("FAIL \(p)"); continue }
  let req = VNRecognizeTextRequest(); req.recognitionLanguages = ["zh-Hans","en-US"]; req.recognitionLevel = .accurate
  try? VNImageRequestHandler(cgImage: cg).perform([req])
  let txt = (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
  print(txt)
}
