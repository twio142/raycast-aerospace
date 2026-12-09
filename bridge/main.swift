// aerospace-bridge: a small client for the AeroSpace server's Unix socket.
//
// Each AeroSpace command runs over its own connection: write uint32(1)
// (protocol version, little-endian), read the server's uint32 version, write a
// length-prefixed (uint32 LE) JSON request, read a length-prefixed JSON answer.
// Every connection has a 2 s deadline.
//
// Success: exit 0. Failure: the message on stderr, exit 1.

import Darwin
import Foundation

// MARK: - Errors and output

struct BridgeError: Error {
    let message: String
    init(_ message: String) { self.message = message }
}

func writeStderr(_ text: String) {
    FileHandle.standardError.write(Data((text + "\n").utf8))
}

func fail(_ message: String) -> Never {
    writeStderr(message)
    exit(1)
}

let usage = """
    usage: aerospace-bridge <subcommand> [args]
      data [<ws>]
      focus <window-id>
      close <window-id>
      join <window-id> <ws>
      break <window-id>
      next-monitor <window-id>
      switch <ws>
      prev | next | next-or-new
    """

// MARK: - Socket client

let socketPath = "/tmp/bobko.aerospace-\(NSUserName()).sock"
let connectionDeadline: TimeInterval = 2

struct Request: Encodable {
    let args: [String]
    let stdin: String

    enum CodingKeys: String, CodingKey { case args, stdin, windowId, workspace }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(args, forKey: .args)
        try c.encode(stdin, forKey: .stdin)
        try c.encodeNil(forKey: .windowId)
        try c.encodeNil(forKey: .workspace)
    }
}

struct Answer: Decodable {
    let exitCode: Int32
    let stdout: String?
    let stderr: String?
}

func errnoMessage(_ code: Int32 = errno) -> String {
    String(cString: strerror(code))
}

final class Connection {
    private let fd: Int32
    private let deadline: TimeInterval

    init() throws {
        deadline = ProcessInfo.processInfo.systemUptime + connectionDeadline
        fd = socket(AF_UNIX, SOCK_STREAM, 0)
        if fd < 0 { throw BridgeError("socket: \(errnoMessage())") }

        var on: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))

        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let pathBytes = Array(socketPath.utf8)
        guard pathBytes.count < MemoryLayout.size(ofValue: addr.sun_path) else {
            close(fd)
            throw BridgeError("socket path too long: \(socketPath)")
        }
        withUnsafeMutableBytes(of: &addr.sun_path) { $0.copyBytes(from: pathBytes) }
        addr.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)

        try applyTimeout()
        let rc = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        if rc != 0 {
            let code = errno
            close(fd)
            if code == ENOENT || code == ECONNREFUSED {
                throw BridgeError("AeroSpace is not running (can't connect to \(socketPath): \(errnoMessage(code)))")
            }
            throw BridgeError("can't connect to \(socketPath): \(errnoMessage(code))")
        }
    }

    deinit { close(fd) }

    /// Sets the socket's send and receive timeouts to the time left before the deadline.
    private func applyTimeout() throws {
        let remaining = deadline - ProcessInfo.processInfo.systemUptime
        if remaining <= 0 { throw BridgeError("timed out talking to AeroSpace") }
        var tv = timeval(tv_sec: Int(remaining), tv_usec: Int32((remaining - Double(Int(remaining))) * 1_000_000))
        if tv.tv_sec == 0 && tv.tv_usec == 0 { tv.tv_usec = 1 }
        let size = socklen_t(MemoryLayout<timeval>.size)
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, size)
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, size)
    }

    func write(_ bytes: [UInt8]) throws {
        var offset = 0
        while offset < bytes.count {
            try applyTimeout()
            let n = bytes.withUnsafeBytes { buf in
                Darwin.write(fd, buf.baseAddress! + offset, buf.count - offset)
            }
            if n < 0 {
                if errno == EINTR { continue }
                if errno == EAGAIN || errno == EWOULDBLOCK { throw BridgeError("timed out talking to AeroSpace") }
                throw BridgeError("write to AeroSpace socket: \(errnoMessage())")
            }
            offset += n
        }
    }

    func read(_ count: Int) throws -> [UInt8] {
        var bytes = [UInt8](repeating: 0, count: count)
        var offset = 0
        while offset < count {
            try applyTimeout()
            let n = bytes.withUnsafeMutableBytes { buf in
                Darwin.read(fd, buf.baseAddress! + offset, count - offset)
            }
            if n < 0 {
                if errno == EINTR { continue }
                if errno == EAGAIN || errno == EWOULDBLOCK { throw BridgeError("timed out talking to AeroSpace") }
                throw BridgeError("read from AeroSpace socket: \(errnoMessage())")
            }
            if n == 0 { throw BridgeError("AeroSpace closed the connection") }
            offset += n
        }
        return bytes
    }

    func writeUInt32(_ value: UInt32) throws {
        try write(withUnsafeBytes(of: value.littleEndian) { Array($0) })
    }

    func readUInt32() throws -> UInt32 {
        let b = try read(4)
        return UInt32(b[0]) | UInt32(b[1]) << 8 | UInt32(b[2]) << 16 | UInt32(b[3]) << 24
    }
}

/// Runs one AeroSpace command over a fresh connection and returns its stdout.
/// A non-zero exitCode is an error carrying the command's stderr.
func aero(_ args: String..., stdin: String = "") throws -> String {
    try aero(args, stdin: stdin)
}

func aero(_ args: [String], stdin: String = "") throws -> String {
    let conn = try Connection()
    try conn.writeUInt32(1)
    _ = try conn.readUInt32()

    let payload = try JSONEncoder().encode(Request(args: args, stdin: stdin))
    try conn.writeUInt32(UInt32(payload.count))
    try conn.write(Array(payload))

    let length = try conn.readUInt32()
    let body = try conn.read(Int(length))
    let answer: Answer
    do {
        answer = try JSONDecoder().decode(Answer.self, from: Data(body))
    } catch {
        throw BridgeError("invalid answer from AeroSpace: \(error)")
    }
    if answer.exitCode != 0 {
        let stderr = (answer.stderr ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        throw BridgeError("aerospace \(args.joined(separator: " ")): \(stderr.isEmpty ? "exit code \(answer.exitCode)" : stderr)")
    }
    return answer.stdout ?? ""
}

// MARK: - data

struct Workspace: Codable {
    let workspace: String
    let workspaceIsFocused: Bool
    let monitorName: String

    enum CodingKeys: String, CodingKey {
        case workspace
        case workspaceIsFocused = "workspace-is-focused"
        case monitorName = "monitor-name"
    }
}

struct Window: Codable {
    let windowId: Int
    let windowTitle: String
    let windowIsFullscreen: Bool
    let appName: String
    let appBundlePath: String
    let workspace: String
    let workspaceIsFocused: Bool
    let monitorName: String

    enum CodingKeys: String, CodingKey {
        case windowId = "window-id"
        case windowTitle = "window-title"
        case windowIsFullscreen = "window-is-fullscreen"
        case appName = "app-name"
        case appBundlePath = "app-bundle-path"
        case workspace
        case workspaceIsFocused = "workspace-is-focused"
        case monitorName = "monitor-name"
    }
}

struct DataOutput: Encodable {
    let focused: String
    let workspaces: [Workspace]
    let windows: [Window]
}

func decode<T: Decodable>(_ type: T.Type, _ text: String, from command: String) throws -> T {
    do {
        return try JSONDecoder().decode(type, from: Data(text.utf8))
    } catch {
        throw BridgeError("can't parse the output of aerospace \(command): \(error)")
    }
}

func data(workspace: String?) throws {
    let focused = try aero("list-workspaces", "--focused")
        .trimmingCharacters(in: .whitespacesAndNewlines)

    let workspacesJSON = try aero(
        "list-workspaces", "--monitor", "all", "--empty", "no", "--json",
        "--format", "%{workspace}%{workspace-is-focused}%{monitor-name}")
    let workspaces = try decode([Workspace].self, workspacesJSON, from: "list-workspaces")

    let scope = workspace.map { ["--workspace", $0] } ?? ["--all"]
    let windowsJSON = try aero(
        ["list-windows"] + scope + [
            "--json", "--format",
            "%{window-id}%{window-title}%{window-is-fullscreen}%{app-name}%{app-bundle-path}%{workspace}%{workspace-is-focused}%{monitor-name}",
        ])
    let windows = try decode([Window].self, windowsJSON, from: "list-windows")

    let encoder = JSONEncoder()
    encoder.outputFormatting = [.withoutEscapingSlashes, .sortedKeys]
    let out = try encoder.encode(DataOutput(focused: focused, workspaces: workspaces, windows: windows))
    FileHandle.standardOutput.write(out)
    FileHandle.standardOutput.write(Data("\n".utf8))
}

// MARK: - Subcommands

func windowId(_ arg: String) throws -> String {
    guard Int(arg) != nil else { throw BridgeError("invalid window id: \(arg)") }
    return arg
}

func run(_ sub: String, _ args: [String]) throws {
    func expect(_ count: Int) throws {
        if args.count != count { throw BridgeError("wrong number of arguments for \(sub)\n\(usage)") }
    }

    switch sub {
    case "data":
        if args.count > 1 { throw BridgeError("wrong number of arguments for data\n\(usage)") }
        try data(workspace: args.first)

    case "focus", "close":
        try expect(1)
        _ = try aero(sub, "--window-id", windowId(args[0]))

    case "join":
        try expect(2)
        _ = try aero("move-node-to-workspace", args[1], "--window-id", windowId(args[0]), "--focus-follows-window")

    case "break":
        try expect(1)
        // The relative --stdin form of move-node-to-workspace can't take
        // --window-id, so focus the window first and let it act on that.
        _ = try aero("focus", "--window-id", windowId(args[0]))
        let empty = try aero("list-workspaces", "--monitor", "focused", "--empty", "--visible", "no")
        _ = try aero("move-node-to-workspace", "--wrap-around", "--stdin", "--focus-follows-window", "next", stdin: empty)

    case "next-monitor":
        try expect(1)
        _ = try aero("move-node-to-monitor", "--window-id", windowId(args[0]), "--wrap-around", "next")

    case "switch":
        try expect(1)
        _ = try aero("workspace", args[0])

    case "prev", "next":
        try expect(0)
        let list = try aero("list-workspaces", "--monitor", "focused", "--empty", "no")
        _ = try aero("workspace", "--wrap-around", "--stdin", sub, stdin: list)

    case "next-or-new":
        try expect(0)
        // The next non-empty hidden workspace; if none is hidden, the next empty one.
        let hidden = try aero("list-workspaces", "--monitor", "focused", "--empty", "no", "--visible", "no")
        let filter =
            hidden.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? ["--empty"] : ["--empty", "no"]
        let list = try aero(["list-workspaces", "--monitor", "focused"] + filter)
        _ = try aero("workspace", "--wrap-around", "--stdin", "next", stdin: list)

    default:
        throw BridgeError("unknown subcommand: \(sub)\n\(usage)")
    }
}

let argv = Array(CommandLine.arguments.dropFirst())
guard let sub = argv.first else { fail(usage) }
do {
    try run(sub, Array(argv.dropFirst()))
} catch let error as BridgeError {
    fail(error.message)
} catch {
    fail("\(error)")
}
