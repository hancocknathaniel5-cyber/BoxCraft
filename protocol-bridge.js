import { createServer } from 'net'
import WebSocket from 'ws'

/**
 * BoxCraft Java Minecraft Protocol Bridge
 * Translates between BoxCraft WebSocket protocol and Minecraft Java Edition protocol
 *
 * This enables 3DS homebrew Minecraft clones (which implement Java protocol)
 * and other Java Minecraft clients to connect to BoxCraft.
 *
 * Architecture:
 *   Minecraft Java Client → Bridge → BoxCraft WebSocket Server
 *       TCP:25565           TCP→WS       WS:8000 /ws
 *
 * Usage:
 *   node gateway.js [boxcraft-host] [boxcraft-port] [java-port]
 *
 * Compatible with:
 *   - 3DS homebrew Minecraft clones using Java protocol
 *   - Minecraft Java Edition clients
 */

class ProtocolBuffer {
  constructor() {
    this.buffer = new Uint8Array(65536)
    this.offset = 0
  }

  writeVarInt(value) {
    while (value > 0x7f) {
      this.ensureCapacity(this.offset + 1)
      this.buffer[this.offset++] = (value & 0x7f) | 0x80
      value >>>= 7
    }
    this.ensureCapacity(this.offset + 1)
    this.buffer[this.offset++] = value
  }

  writeDouble(value) {
    this.ensureCapacity(this.offset + 8)
    const view = new DataView(this.buffer.buffer, 0, this.buffer.byteLength)
    view.setFloat64(this.offset, value, false)
    this.offset += 8
  }

  writeFloat(value) {
    this.ensureCapacity(this.offset + 4)
    const view = new DataView(this.buffer.buffer, 0, this.buffer.byteLength)
    view.setFloat32(this.offset, value, false)
    this.offset += 4
  }

  writeByte(value) {
    this.ensureCapacity(this.offset + 1)
    this.buffer[this.offset++] = value & 0xff
  }

  writeString(str) {
    const encoder = new TextEncoder()
    const bytes = encoder.encode(str)
    this.writeVarInt(bytes.length)
    this.ensureCapacity(this.offset + bytes.length)
    this.buffer.set(bytes, this.offset)
    this.offset += bytes.length
  }

  writeUUID(uuid) {
    const hex = uuid.replace(/-/g, '')
    for (let i = 0; i < 16; i++) {
      this.ensureCapacity(this.offset + 1)
      this.buffer[this.offset++] = parseInt(hex.substr(i * 2, 2), 16)
    }
  }

  writeBoolean(value) {
    this.ensureCapacity(this.offset + 1)
    this.buffer[this.offset++] = value ? 1 : 0
  }

  writeBigUint64(value) {
    this.ensureCapacity(this.offset + 8)
    const view = new DataView(this.buffer.buffer, 0, this.buffer.byteLength)
    view.setBigUint64(this.offset, BigInt(value), false)
    this.offset += 8
  }

  toArray() {
    return this.buffer.slice(0, this.offset)
  }

  ensureCapacity(size) {
    if (size > this.buffer.length) {
      const newBuffer = new Uint8Array(Math.max(this.buffer.length * 2, size))
      newBuffer.set(this.buffer)
      this.buffer = newBuffer
    }
  }

  reset() {
    this.offset = 0
  }
}

class ProtocolReader {
  constructor(data) {
    this.data = data instanceof Uint8Array ? data : new Uint8Array(data)
    this.offset = 0
  }

  readVarInt() {
    let result = 0
    let shift = 0
    let b
    do {
      if (this.offset >= this.data.length) return 0
      b = this.data[this.offset++]
      result |= (b & 0x7f) << shift
      shift += 7
    } while ((b & 0x80) !== 0)
    return result
  }

  readDouble() {
    const view = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength)
    const value = view.getFloat64(this.offset, false)
    this.offset += 8
    return value
  }

  readFloat() {
    const view = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength)
    const value = view.getFloat32(this.offset, false)
    this.offset += 4
    return value
  }

  readByte() {
    return this.data[this.offset++]
  }

  readString() {
    const length = this.readVarInt()
    const decoder = new TextDecoder()
    const str = decoder.decode(this.data.slice(this.offset, this.offset + length))
    this.offset += length
    return str
  }
}

const PACKET_IDS = {
  LOGIN_START: 0x00,
  LOGIN_SUCCESS: 0x02,
  JOIN_GAME: 0x30,
  SPAWN_POSITION: 0x36,
  PLAYER_POSITION_AND_LOOK: 0x38,
  BLOCK_CHANGE: 0x0A,
  CHAT_MESSAGE: 0x0F,  // In Minecraft 1.20.1 PLAY phase
  KEEP_ALIVE: 0x2B,
  DISCONNECT: 0x1A
}

const BOXCRAFT_MESSAGES = {
  HELLO: 'hello',
  ROOM_JOIN: 'room_join',
  ROOM_CREATE: 'room_create',
  ROOM_UPDATE: 'room_update',
  ROOM_ERROR: 'room_error',
  POS3D: 'pos3d',
  BLOCK_SET: 'block_set',
  MATCH_STATE: 'match_state',
  MATCH_EVENT: 'match_event',
  ROOM_LEAVE: 'room_leave',
  CLIENT: 'client'  // For browser clients to send messages to Java clients
}

class Player {
  constructor(socket, hostname, protocolVersion = 586) {
    this.socket = socket
    this.hostname = hostname
    this.protocolVersion = protocolVersion
    this.uuid = '00000000-0000-0000-0000-000000000001'
    this.name = hostname.substring(0, 16) || 'Anonymous'
    this.position = { x: 0, y: 64, z: 0 }
    this.yaw = 0
    this.pitch = 0
    this.health = 20
    this.gameMode = 0
    this.motd = 'BoxCraft Server'
  }

  sendPacket(packetId, data) {
    const encoder = new ProtocolBuffer()
    encoder.writeVarInt(packetId)
    if (data) {
      encoder.ensureCapacity(encoder.offset + data.length)
      encoder.buffer.set(data, encoder.offset)
      encoder.offset += data.length
    }

    const packetData = encoder.toArray()
    const packed = new ProtocolBuffer()
    packed.writeVarInt(packetData.length)
    packed.buffer.set(packetData, packed.offset)
    packed.offset += packetData.length
    this.socket.send(packed.toArray())
  }

  sendLoginSuccess() {
    const encoder = new ProtocolBuffer()
    encoder.writeUUID(this.uuid)
    encoder.writeString(this.name)
    this.sendPacket(PACKET_IDS.LOGIN_SUCCESS, encoder.toArray())
  }

  sendJoinGame(eid, gamemode) {
    const encoder = new ProtocolBuffer()
    // Minecraft 1.20.1 JOIN_GAME packet fields (15 total)
    encoder.writeVarInt(eid) // entity_id
    encoder.writeUUID(this.uuid) // player_UUID
    encoder.writeString(this.name) // player_name
    encoder.writeVarInt(gamemode) // game_mode (0=survival, 1=creative)
    encoder.writeVarInt(1) // display_mode (1=full)
    encoder.writeVarInt(0) // dimension (0=overworld)
    encoder.writeVarInt(0) // hashed_seed
    encoder.writeString('minecraft:overworld') // level_type
    encoder.writeBoolean(false) // hardcore
    encoder.writeVarInt(2) // difficulty (0=peaceful, 1=easy, 2=normal, 3=hard)
    encoder.writeBoolean(true) // reset_death_on_respawn
    encoder.writeVarInt(0) // portal_x (for dimension switching)
    encoder.writeVarInt(0) // portal_yaw
    encoder.writeVarInt(0) // debug (0=false, 1=true)
    this.sendPacket(PACKET_IDS.JOIN_GAME, encoder.toArray())
  }

  sendSpawnPosition(x, y, z) {
    const encoder = new ProtocolBuffer()
    // Minecraft 1.20.1 SPAWN_POSITION packet (4 fields)
    encoder.writeVarInt(Math.floor(x))
    encoder.writeVarInt(Math.floor(y))
    encoder.writeVarInt(Math.floor(z))
    encoder.writeVarInt(0)  // spawn_angle (degrees, 0=up)
    this.sendPacket(PACKET_IDS.SPAWN_POSITION, encoder.toArray())
  }

  sendPlayerPositionAndLook(x, y, z, yaw, pitch, flags) {
    const encoder = new ProtocolBuffer()
    encoder.writeDouble(x)
    encoder.writeDouble(y)
    encoder.writeDouble(z)
    encoder.writeFloat(yaw)
    encoder.writeFloat(pitch)
    encoder.writeByte(flags || 0)  // relative flags (0x30 = all absolute)
    this.sendPacket(PACKET_IDS.PLAYER_POSITION_AND_LOOK, encoder.toArray())
  }

  sendChatMessage(message) {
    const encoder = new ProtocolBuffer()
    encoder.writeString(JSON.stringify({ text: message }))
    encoder.writeUUID('00000000-0000-0000-0000-000000000000')  // sender UUID (all zeros)
    encoder.writeVarInt(0)  // chat type index (0 = chat)
    encoder.writeString('')  // chat type name
    this.sendPacket(PACKET_IDS.CHAT_MESSAGE, encoder.toArray())
  }

  sendDisconnect(reason) {
    const encoder = new ProtocolBuffer()
    encoder.writeString(reason || 'Disconnected')
    this.sendPacket(PACKET_IDS.DISCONNECT, encoder.toArray())
  }

  sendBlockChange(x, y, z, blockId) {
    // Pack block position properly with signed coordinates
    let px = Math.floor(x) & 0x3ffffff
    if (x < 0) px = (x + 0x400000) & 0x3ffffff
    let pz = Math.floor(z) & 0x3ffffff
    if (z < 0) pz = (z + 0x400000) & 0x3ffffff
    const py = Math.floor(y) & 0xfff
    if (y < 0) py = (y + 0x1000) & 0xfff

    const value = (px << 38) | (pz << 12) | py
    const packedPos = new Uint8Array(8)
    const view = new DataView(packedPos.buffer)
    view.setBigUint64(0n, BigInt(value), false)

    // Block state (convert BoxCraft block to Minecraft state)
    const blockSize = this.boxToMinecraftBlock(blockId) || 1

    // Build packet payload: 8-byte position + block state varint
    const blockStateBytes = new ProtocolBuffer()
    blockStateBytes.writeVarInt(blockSize)

    // Send BLOCK_CHANGE (0x0A) packet to Java client
    const packetData = new Uint8Array(8 + blockStateBytes.offset)
    packetData.set(packedPos, 0)
    packetData.set(blockStateBytes.buffer.slice(0, blockStateBytes.offset), 8)

    this.sendPacket(PACKET_IDS.BLOCK_CHANGE, packetData)
  }

  boxToMinecraftBlock(boxId) {
    // Convert BoxCraft block ID to Minecraft block state ID
    const boxToState = {
      0: 0,   // air
      1: 8,   // grass_block
      2: 9,   // dirt
      3: 1,   // stone
      7: 33   // bedrock
    }
    return boxToState[boxId] || 1  // Default to stone
  }
}

class BoxCraftJavaBridge {
  constructor(boxcraftHost = 'localhost', boxcraftPort = 8000, javaPort = 25565) {
    this.boxcraftHost = boxcraftHost
    this.boxcraftPort = boxcraftPort
    this.javaPort = javaPort
    this.motd = 'BoxCraft Server'
    this.gamemode = 0  // 0 = Survival, 1 = Creative

    this.players = new Map()
    this.ws = null
    this.tcpServer = null

    this.started = false
  }

  async initBoxCraftConnection() {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Connection timeout - BoxCraft server not reachable at ws://${this.boxcraftHost}:${this.boxcraftPort}/ws`))
      }, 10000)

      this.ws = new WebSocket(`ws://${this.boxcraftHost}:${this.boxcraftPort}/ws`)

      this.ws.on('open', () => {
        clearTimeout(timeout)
        console.log('[Bridge] Connected to BoxCraft server')
        this.sendHello()
        resolve()
      })

      this.ws.on('message', (data) => {
        const msg = JSON.parse(data.toString())
        this.handleBoxCraftMessage(msg)
      })

      this.ws.on('close', () => {
        clearTimeout(timeout)
        console.log('[Bridge] Disconnected from BoxCraft')
      })

      this.ws.on('error', (err) => {
        clearTimeout(timeout)
        console.error('[Bridge] WebSocket error:', err.message)
        reject(err)
      })
    })
  }

  sendHello() {
    this.ws.send(JSON.stringify({ t: BOXCRAFT_MESSAGES.HELLO }))
  }

  sendToBoxCraft(msg) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(msg))
    }
  }

  handleBoxCraftMessage(msg) {
    switch (msg.t) {
      case BOXCRAFT_MESSAGES.ROOM_JOIN:
        this.handlePlayerJoin(msg)
        break
      case BOXCRAFT_MESSAGES.ROOM_CREATE:
        this.handleRoomCreate(msg)
        break
      case BOXCRAFT_MESSAGES.ROOM_UPDATE:
        this.broadcastRoomUpdate(msg)
        break
      case BOXCRAFT_MESSAGES.POS3D:
        this.broadcastPosition(msg)
        break
      case BOXCRAFT_MESSAGES.BLOCK_SET:
        this.broadcastBlockChange(msg)
        break
      case BOXCRAFT_MESSAGES.ROOM_ERROR:
        this.sendErrorMessage(msg)
        break
      case BOXCRAFT_MESSAGES.MATCH_STATE:
        this.broadcastGameState(msg)
        break
      case BOXCRAFT_MESSAGES.MATCH_EVENT:
        this.handleMatchEvent(msg)
        break
      case BOXCRAFT_MESSAGES.ROOM_LEAVE:
        this.handlePlayerLeave(msg)
        break
      case BOXCRAFT_MESSAGES.CLIENT:
        this.handleClientMessage(msg)
        break
    }
  }

  handleClientMessage(msg) {
    // Forward messages from browser clients to Java clients
    // msg.sender: name of browser client sending the message
    // msg.content: message content to send to all Java clients
    const message = msg.content || String(msg)
    this.players.forEach(player => {
      player.sendChatMessage(`(${msg.sender}): ${message}`)
    })
    console.log('[Bridge] Client message from', msg.sender, ':', message)
  }

  handlePlayerJoin(msg) {
    this.broadcastRoomUpdate({ t: BOXCRAFT_MESSAGES.ROOM_UPDATE, name: msg.name, message: 'joined' })
    console.log('[Bridge] Player', msg.name, 'joined via browser')
  }

  handlePlayerLeave(msg) {
    this.broadcastRoomUpdate({ t: BOXCRAFT_MESSAGES.ROOM_UPDATE, name: msg.name, message: 'left' })
    console.log('[Bridge] Player', msg.name, 'left')
  }

  handleRoomCreate(msg) {
    this.broadcastRoomUpdate({ t: BOXCRAFT_MESSAGES.ROOM_UPDATE, name: msg.name, message: 'created room' })
    console.log('[Bridge] Player', msg.name, 'created room')
  }

  handleMatchEvent(msg) {
    const eventMsg = msg.message || 'Match event: ' + msg.event
    this.players.forEach(player => {
      player.sendChatMessage(eventMsg)
    })
    console.log('[Bridge] Match event:', msg)
  }

  broadcastRoomUpdate(msg) {
    this.players.forEach(player => {
      player.sendChatMessage(msg.name + ': ' + (msg.message || 'joined the game'))
    })
  }

  broadcastPosition(msg) {
    this.players.forEach(player => {
      if (player.name !== msg.name) {
        player.sendPlayerPositionAndLook(
          msg.pos.x, msg.pos.y, msg.pos.z,
          msg.yaw || 0, msg.pitch || 0, 0x30
        )
      }
    })
  }

  broadcastBlockChange(msg) {
    // Forward block changes to all Java clients
    // msg contains: x, y, z, block (BoxCraft block id)
    this.players.forEach(player => {
      // Send BLOCK_CHANGE (0x0A) packet to Java clients
      player.sendBlockChange(msg.x, msg.y, msg.z, msg.block)
    })
  }

  sendErrorMessage(msg) {
    this.players.forEach(player => {
      player.sendChatMessage('Error: ' + msg.message)
    })
  }

  broadcastGameState(msg) {
    this.players.forEach(player => {
      player.sendChatMessage('Game: ' + msg.state + ' (stage: ' + msg.stage + ')')
    })
  }

  handleTcpConnection(socket) {
    const clientId = `${socket.remoteAddress}:${socket.remotePort}`
    let buffer = new Uint8Array(0)
    let keepAliveInterval = null

    socket.on('data', (data) => {
      const newData = data instanceof Uint8Array ? data : new Uint8Array(data)
      const newBuffer = new Uint8Array(buffer.length + newData.length)
      newBuffer.set(buffer, 0)
      newBuffer.set(newData, buffer.length)
      buffer = newBuffer

      while (buffer.length > 0) {
        const lengthReader = new ProtocolReader(buffer)
        const packetLength = lengthReader.readVarInt()
        const lengthSize = lengthReader.offset

        if (buffer.length < lengthSize + packetLength) {
          break
        }

        const packet = buffer.slice(lengthSize, lengthSize + packetLength)
        buffer = buffer.slice(lengthSize + packetLength)
        this.handlePacket(socket, packet)
      }
    })

    const cleanup = () => {
      this.players.delete(socket)
      if (keepAliveInterval) {
        clearInterval(keepAliveInterval)
        keepAliveInterval = null
      }
    }

    socket.on('close', () => {
      cleanup()
      console.log('[Bridge] Java client disconnected')
    })

    socket.on('error', (err) => {
      console.error('[Bridge] Socket error:', err.message)
      cleanup()
    })

    keepAliveInterval = setInterval(async () => {
      const player = this.players.get(socket)
      if (player) {
        const encoder = new ProtocolBuffer()
        encoder.writeBigUint64(BigInt(Date.now()))
        player.sendPacket(PACKET_IDS.KEEP_ALIVE, encoder.toArray())
      }
    }, 15000)
  }

  handlePacket(socket, packet) {
    if (packet.length < 1) return

    const reader = new ProtocolReader(packet)
    const packetId = reader.readVarInt()

    switch (packetId) {
      case PACKET_IDS.LOGIN_START:
        this.handleLoginStart(socket, reader)
        break
      case PACKET_IDS.PLAYER_POSITION_AND_LOOK:
        this.handlePlayerMovement(socket, reader)
        break
      case PACKET_IDS.BLOCK_CHANGE:
        this.handleBlockChange(socket, reader)
        break
      default:
        // Silently ignore other packets for now
        break
    }
  }

  handleBlockChange(socket, reader) {
    // BLOCK_CHANGE (0x0A) packet: 8-byte packed position + VarInt block state
    if (reader.offset + 8 > reader.data.length) return

    const packedPos = reader.data.slice(reader.offset, reader.offset + 8)
    reader.offset += 8

    if (reader.offset >= reader.data.length) return
    const blockState = reader.readVarInt()

    // Unpack position from 64-bit value
    const view = new DataView(packedPos.buffer, packedPos.byteOffset, packedPos.byteLength)
    const value = Number(view.getBigUint64(0, false))

    const x = value >> 38
    const z = (value >> 12) & 0x3ffffff
    const y = value & 0xfff

    // Handle negative coordinates (two's complement)
    const fx = x >= (1 << 25) ? x - (1 << 26) : x
    const fy = y >= (1 << 11) ? y - (1 << 12) : y
    const fz = z >= (1 << 25) ? z - (1 << 26) : z

    // Convert Minecraft block state to BoxCraft block ID
    const boxId = this.minecraftBlockToBoxcraft(blockState)

    console.log('[Bridge] Block change from Java:', fx, fy, fz, 'block:', boxId)

    // Forward to BoxCraft WebSocket server
    this.sendToBoxCraft({
      t: BOXCRAFT_MESSAGES.BLOCK_SET,
      x: fx,
      y: fy,
      z: fz,
      block: boxId
    })
  }

  minecraftBlockToBoxcraft(blockState) {
    // Reverse mapping: Minecraft block state ID to BoxCraft block ID
    const stateToBox = {
      0: 0,   // air
      8: 1,   // grass_block -> grass
      9: 2,   // dirt -> dirt
      1: 3,   // stone -> stone
      33: 7   // bedrock -> bedrock
    }
    return stateToBox[blockState] || 1  // Default to stone for unknown
  }

  handleLoginStart(socket, reader) {
    const protocolVersion = reader.readVarInt() || 586
    const hostname = reader.readString()
    const gameMode = reader.readVarInt() || this.gamemode

    console.log('[Bridge] Java client login:', hostname, '(protocol:', protocolVersion, ', mode:', gameMode, ')')

    const playerName = hostname.substring(0, 16) || 'Player_' + Math.floor(Math.random() * 1000)

    const player = new Player(socket, playerName, protocolVersion)
    player.gameMode = gameMode

    this.players.set(socket, player)

    // Send Minecraft responses
    player.sendLoginSuccess()
    player.sendJoinGame(1, gameMode)
    player.sendSpawnPosition(0, 64, 0)
    player.sendPlayerPositionAndLook(0, 64, 0, 0, 0, 0x30)

    // Register with BoxCraft
    this.sendToBoxCraft({
      t: BOXCRAFT_MESSAGES.ROOM_JOIN,
      name: player.name,
      skin: 'forest',
      source: 'java'
    })

    console.log('[Bridge] Player', player.name, 'joined BoxCraft')
  }

  handlePlayerMovement(socket, reader) {
    const x = reader.readDouble()
    const y = reader.readDouble()
    const z = reader.readDouble()
    const yaw = reader.readFloat() || 0
    const pitch = reader.readFloat() || 0
    const flags = reader.readByte() || 0

    const player = this.players.get(socket)
    if (!player) return

    player.position = { x, y, z }
    player.yaw = yaw
    player.pitch = pitch

    // Send to BoxCraft
    this.sendToBoxCraft({
      t: BOXCRAFT_MESSAGES.POS3D,
      name: player.name,
      pos: { x, y, z },
      yaw,
      pitch,
      health: player.health
    })
  }

  createTcpServer() {
    return createServer(this.handleTcpConnection.bind(this))
  }

  async startBridge() {
    try {
      await this.initBoxCraftConnection()

      this.tcpServer = this.createTcpServer()

      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('TCP server failed to start - port may be in use'))
        }, 5000)

        this.tcpServer.listen(this.javaPort, () => {
          clearTimeout(timeout)
          console.log('[Bridge] Java protocol server listening on port', this.javaPort)
          console.log('[Bridge] Connect Minecraft Java Edition client to port', this.javaPort)
          console.log('[Bridge] To find your local IP: Windows: ipconfig | findstr IPv4')
          resolve()
        })

        this.tcpServer.on('error', (err) => {
          clearTimeout(timeout)
          reject(err)
        })
      })

      this.started = true
      console.log('[Bridge] Bridge started successfully')
    } catch (err) {
      console.error('[Bridge] Failed to start:', err.message)
      throw err
    }
  }

  stop() {
    this.started = false
    if (this.ws) this.ws.close()
    if (this.tcpServer) this.tcpServer.close()
  }
}

export { BoxCraftJavaBridge, Player, ProtocolBuffer, ProtocolReader, PACKET_IDS, BOXCRAFT_MESSAGES }
export default BoxCraftJavaBridge

// CLI entry point for Node.js (only run when executed directly)
const isMainModule = import.meta.url === `file://${process.argv[1]}`

if (isMainModule) {
  const args = process.argv.slice(2)
  const boxcraftHost = args[0] || 'localhost'
  const boxcraftPort = parseInt(args[1]) || 8000
  const javaPort = parseInt(args[2]) || 25565

  console.log(`
BoxCraft Java Minecraft Protocol Bridge
========================================
BoxCraft server: ${boxcraftHost}:${boxcraftPort}
Java client port: ${javaPort}

Usage:
  node protocol-bridge.js [boxcraft-host] [boxcraft-port] [java-port]

Example:
  node protocol-bridge.js localhost 8000 25565

Then connect Minecraft Java Edition client:
  Multiplayer -> Add Server
  Server Name: BoxCraft
  Server Address: <your-ip>:25565
  `)

  ;(async () => {
    try {
      const bridge = new BoxCraftJavaBridge(boxcraftHost, boxcraftPort, javaPort)
      await bridge.startBridge()

      // Handle graceful shutdown
      process.on('SIGINT', () => {
        console.log('\n[Bridge] Shutting down...')
        bridge.stop()
        process.exit(0)
      })
    } catch (err) {
      console.error('[Bridge] Failed to start:', err.message)
      process.exit(1)
    }
  })()
}