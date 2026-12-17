# BoxCraft 10.1.7 - Sunlit Storybook palette and texture preset
# MicroPython / RP2350. Browser clients connect over WebSocket (port 8000).
# TCP port 25565 provides a limited Minecraft Java 1.20.1 world preview: status/login,
# Join Game, five browser-exported chunks, player visibility and optional resource pack.
# This is not a full vanilla server and does not yet provide the persistent Main World.
# The Pico owns room/world identity, validated block edits, player snapshots,
# persistent world edits, and the shared day/night clock.

import network
import usocket as socket
import uasyncio as asyncio
import ujson as json
import ubinascii
import uhashlib
import random
import gc
import time
import os
import machine
import rp2

VERSION = '10.1.7-sunlit-storybook'
GENERATOR_VERSION = 'boxcraft-terrain-9.0.0'
WIFI_SSID = ''
WIFI_PASSWORD = ''
AP_SSID = 'BoxCraft'
AP_PASSWORD = ''
PORT = 8000
MC_PORT = 25565
MC_PROTOCOL_VERSION = 763
MAX_CLIENTS = 4
MAX_ROOMS = 4
MAX_SAVED_WORLDS = 3
MAX_MESSAGE = 24576
MAX_BLOCK_EDITS = 384
MAX_TERRAIN_CHUNKS = 5
MAX_TERRAIN_CHUNK_B64 = 20000
MAX_CHUNK_PART_SIZE = 5200
MAX_CHUNK_PARTS = 4
MAX_TERRAIN_RLE_BYTES = 14800
MAX_BLOCK_ID = 199
WORLD_MIN_Y = -100
WORLD_MAX_Y = 60
MAX_COORD = 4096
PLAYER_TIMEOUT_MS = 30000
PLAYER_SAVE_INTERVAL_MS = 30000
WORLD_DAY_SECONDS = 960.0
SAVE_DEBOUNCE_MS = 4500
SAVE_FILE = 'worlds.json'
SAVE_TEMP = 'worlds.tmp'
RESOURCE_PACK_URL = 'http://192.168.4.1:8000/resource-packs/boxcraft-java-1.20.1.zip'
RESOURCE_PACK_HASH = 'f6930db8ee7b34d3a8d265dd52531cac489205df'

rooms = {}
clients = {}
java_players = {}
next_pid = 1
next_java_pid = 1000
save_dirty = False
save_dirty_at = 0
last_save_ms = 0

# Minecraft 1.20.1 uses protocol version 763. Packet IDs are state-specific.
MC_PACKET_IDS = {
    'HANDSHAKE': 0x00,
    'STATUS_REQUEST': 0x00,
    'STATUS_RESPONSE': 0x00,
    'STATUS_PING': 0x01,
    'STATUS_PONG': 0x01,
    'LOGIN_START': 0x00,
    'LOGIN_DISCONNECT': 0x00
}

# Pico 2 W onboard LED is connected to the CYW43439 wireless chip.
led = None
http_server = None
mc_server = None
server_running = False
mc_server_running = False
bootsel_available = False

# BOOTSEL is a special flash/QSPI button, not a normal GPIO pin.
BOOTSEL_POLL_MS = 120
BOOTSEL_DEBOUNCE_MS = 70


# ============== Minecraft Protocol Implementation ==============

class ProtocolBuffer:
    def __init__(self, size=4096):
        self.buffer = bytearray(size)
        self.offset = 0

    def ensure_capacity(self, size):
        if size > len(self.buffer):
            new_buf = bytearray(max(len(self.buffer) * 2, size))
            new_buf[:self.offset] = self.buffer[:self.offset]
            self.buffer = new_buf

    def write_varint(self, value):
        self.ensure_capacity(self.offset + 5)
        while value > 0x7f:
            self.buffer[self.offset] = (value & 0x7f) | 0x80
            self.offset += 1
            value >>= 7
        self.buffer[self.offset] = value
        self.offset += 1

    def write_double(self, value):
        self.ensure_capacity(self.offset + 8)
        import struct
        struct.pack_into('!d', self.buffer, self.offset, value)
        self.offset += 8

    def write_float(self, value):
        self.ensure_capacity(self.offset + 4)
        import struct
        struct.pack_into('!f', self.buffer, self.offset, value)
        self.offset += 4

    def write_byte(self, value):
        self.ensure_capacity(self.offset + 1)
        self.buffer[self.offset] = value & 0xff
        self.offset += 1

    def write_string(self, s):
        encoded = s.encode('utf-8')
        self.write_varint(len(encoded))
        self.ensure_capacity(self.offset + len(encoded))
        self.buffer[self.offset:self.offset + len(encoded)] = encoded
        self.offset += len(encoded)

    def write_uuid(self, uuid_str):
        hex_str = uuid_str.replace('-', '')
        self.ensure_capacity(self.offset + 16)
        for i in range(16):
            self.buffer[self.offset] = int(hex_str[i*2:(i+1)*2], 16)
            self.offset += 1

    def write_boolean(self, value):
        self.ensure_capacity(self.offset + 1)
        self.buffer[self.offset] = 1 if value else 0
        self.offset += 1

    def to_bytes(self):
        return bytes(self.buffer[:self.offset])


class ProtocolReader:
    def __init__(self, data):
        if isinstance(data, bytes):
            self.data = data
        else:
            self.data = bytes(data)
        self.offset = 0

    def read_varint(self):
        result = 0
        shift = 0
        while True:
            if self.offset >= len(self.data):
                return 0
            b = self.data[self.offset]
            self.offset += 1
            result |= (b & 0x7f) << shift
            shift += 7
            if not (b & 0x80):
                break
        return result

    def read_double(self):
        import struct
        result = struct.unpack_from('!d', self.data, self.offset)[0]
        self.offset += 8
        return result

    def read_float(self):
        import struct
        result = struct.unpack_from('!f', self.data, self.offset)[0]
        self.offset += 4
        return result

    def read_byte(self):
        result = self.data[self.offset]
        self.offset += 1
        return result

    def read_string(self):
        length = self.read_varint()
        s = self.data[self.offset:self.offset + length].decode('utf-8')
        self.offset += length
        return s

    def read_bytes(self, length):
        result = self.data[self.offset:self.offset + length]
        self.offset += length
        return result


# Java TCP support is implemented below as a protocol-safe status/login listener.


# ============== BoxCraft Core Functions ==============

def setup_led():
    global led
    try:
        led = machine.Pin("LED", machine.Pin.OUT)
        led.value(0)
        return True
    except Exception as exc:
        led = None
        print("Onboard LED unavailable:", exc)
        return False


def led_on():
    if led is not None:
        try:
            led.value(1)
        except Exception:
            pass


def led_off():
    if led is not None:
        try:
            led.value(0)
        except Exception:
            pass


def read_bootsel():
    try:
        return bool(rp2.bootsel_button())
    except Exception:
        return False


def setup_bootsel():
    if not hasattr(rp2, "bootsel_button"):
        print("BOOTSEL reading is unavailable; BoxCraft will start automatically.")
        return False
    try:
        samples = []
        for _ in range(3):
            samples.append(read_bootsel())
            time.sleep_ms(30)
        if all(samples):
            print("BOOTSEL reads pressed while released. Update Pico 2 W MicroPython firmware.")
            print("BoxCraft will start automatically; BOOTSEL toggling is disabled.")
            return False
        print("BOOTSEL toggle ready. Press once to start, again to stop.")
        return True
    except Exception as exc:
        print("BOOTSEL setup failed:", exc)
        print("BoxCraft will start automatically.")
        return False


def now_ms():
    return time.ticks_ms()


def elapsed(a, b):
    return time.ticks_diff(a, b)


def wall_stamp():
    try:
        return int(time.time())
    except Exception:
        return int(now_ms())


def is_ascii_alnum(char):
    """MicroPython-compatible ASCII alphanumeric check (no str.isalnum)."""
    if not char:
        return False
    code = ord(char)
    return (48 <= code <= 57) or (65 <= code <= 90) or (97 <= code <= 122)


def clean_name(value):
    if not isinstance(value, str):
        return 'Player'
    value = ''.join(c for c in value[:16] if is_ascii_alnum(c) or c in ' _-')
    return value.strip() or 'Player'


def clean_skin(value):
    allowed = ('classic', 'forest', 'ember', 'ocean', 'violet', 'monochrome')
    return value if value in allowed else 'classic'


def clean_player_key(value):
    if not isinstance(value, str):
        return ''
    value = ''.join(c for c in value[:40] if is_ascii_alnum(c) or c in '-_')
    return value


def make_code():
    alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    for _ in range(40):
        code = ''.join(alphabet[random.getrandbits(8) % len(alphabet)] for _ in range(6))
        if code not in rooms:
            return code
    return 'BC' + str(now_ms() % 10000).zfill(4)


def make_world_id():
    return '%08x%04x' % (wall_stamp() & 0xffffffff, random.getrandbits(16))


def make_seed():
    return str((random.getrandbits(30) ^ now_ms()) & 0x7fffffff or 1)


def pack(obj):
    return json.dumps(obj).encode()


def empty_inventory():
    return [{'id': 0, 'count': 0} for _ in range(36)]


def parse_inventory(value):
    result = empty_inventory()
    if isinstance(value, list):
        for index in range(min(36, len(value))):
            slot = value[index]
            if not isinstance(slot, dict):
                continue
            try:
                item_id = int(slot.get('id', 0))
                count = int(slot.get('count', 0))
                if 0 <= item_id <= MAX_BLOCK_ID and 0 <= count <= 64:
                    result[index] = {'id': item_id if count else 0, 'count': count}
            except Exception:
                pass
    return result


def parse_saved_blocks(entries):
    blocks = {}
    if not isinstance(entries, list):
        return blocks
    for entry in entries[:MAX_BLOCK_EDITS]:
        try:
            key, block = entry
            x, y, z = [int(v) for v in str(key).split(',')]
            block = int(block)
            if (-MAX_COORD <= x <= MAX_COORD and WORLD_MIN_Y <= y <= WORLD_MAX_Y and
                    -MAX_COORD <= z <= MAX_COORD and 0 <= block <= MAX_BLOCK_ID):
                blocks['%d,%d,%d' % (x, y, z)] = block
        except Exception:
            pass
    return blocks


def mark_dirty():
    global save_dirty, save_dirty_at
    save_dirty = True
    save_dirty_at = now_ms()


def is_world_room(room):
    return room.get('game') == 'world' and room.get('persistent', True)


def room_metadata(room):
    return {'world_id': room.get('world_id', ''),
            'generator': GENERATOR_VERSION,
            'authority': 'pico-world-v1'}


def store_player_record(room, c):
    key = c.get('key')
    if not key or not is_world_room(room):
        return
    records = room.get('player_data')
    if records is None:
        records = {}
        room['player_data'] = records
    if key not in records and len(records) >= MAX_CLIENTS:
        try:
            oldest = next(iter(records))
            del records[oldest]
        except Exception:
            pass
    records[key] = {
        'p': dict(c['p']),
        'inventory': c.get('inventory', empty_inventory()),
        'offhand': c.get('offhand', {'id': 0, 'count': 0})
    }
    room['updated'] = wall_stamp()


def restore_player_record(room, c):
    key = c.get('key')
    if not key:
        return
    record = room.get('player_data', {}).get(key)
    if not isinstance(record, dict):
        return
    p = record.get('p')
    if isinstance(p, dict):
        for name in ('x', 'y', 'z', 'yaw', 'pitch', 'health', 'hunger', 'dead', 'selected', 'held', 'offhand'):
            if name in p:
                c['p'][name] = p[name]
    c['inventory'] = parse_inventory(record.get('inventory'))
    c['restored'] = True
    offhand = record.get('offhand')
    if isinstance(offhand, dict):
        try:
            item_id = max(0, min(MAX_BLOCK_ID, int(offhand.get('id', 0))))
            count = max(0, min(64, int(offhand.get('count', 0))))
            c['offhand'] = {'id': item_id if count else 0, 'count': count}
        except Exception:
            c['offhand'] = {'id': 0, 'count': 0}


def self_state(c):
    return {'p': dict(c['p']),
            'inventory': c.get('inventory', empty_inventory()),
            'offhand': c.get('offhand', {'id': 0, 'count': 0}),
            'restored': bool(c.get('restored', False))}


def world_start_payload(room, c):
    data = {'t': 'world_start', 'code': room['code'], 'game': 'world',
            'seed': room['seed'], 'mode': room['mode'],
            'world_name': room['world_name'], 'time': room['world_time'],
            'players': room_list(room), 'avatars': room_players(room),
            'blocks': [[k, v] for k, v in room['blocks'].items()],
            'drops': room.get('drops', []), 'self': self_state(c)}
    data.update(room_metadata(room))
    return data


def room_list(room):
    out = []
    for pid in room['members']:
        c = clients.get(pid)
        if c:
            out.append({'id': pid, 'name': c['name'], 'skin': c['skin'],
                        'ready': c['ready'], 'host': pid == room['host']})
        elif pid in java_players:
            jp = java_players[pid]
            out.append({'id': pid, 'name': jp.name, 'skin': 'forest',
                        'ready': c.get('ready', True) if c else True, 'host': pid == room['host']})
    return out


def avatar(pid):
    c = clients.get(pid)
    jp = java_players.get(pid)
    if c:
        p = c['p']
        return {'id': pid, 'name': c['name'], 'skin': c['skin'],
                'x': p['x'], 'y': p['y'], 'z': p['z'],
                'yaw': p['yaw'], 'pitch': p['pitch'],
                'health': p['health'], 'hunger': p['hunger'],
                'dead': p['dead'], 'selected': p['selected'],
                'held': p['held'], 'offhand': p['offhand']}
    elif jp:
        return {'id': pid, 'name': jp.name, 'skin': 'forest',
                'x': jp.position['x'], 'y': jp.position['y'], 'z': jp.position['z'],
                'yaw': jp.yaw, 'pitch': jp.pitch,
                'health': jp.health, 'hunger': 20,
                'dead': False, 'selected': 0, 'held': 0, 'offhand': 0}
    return None


def room_players(room):
    out = []
    for pid in room['members']:
        a = avatar(pid)
        if a:
            out.append(a)
    return out


def room_update(room):
    data = {'t': 'room_update', 'code': room['code'], 'game': room['game'],
            'seed': room['seed'], 'mode': room['mode'], 'world_name': room['world_name'],
            'started': room['started'], 'players': room_list(room),
            'status': 'World running' if room['started'] else 'Waiting for players'}
    data.update(room_metadata(room))
    return data


def list_minecraft_player_worlds():
    # Only advertise active BoxCraft survival worlds that already have at
    # least one connected Java client. This is a BoxCraft server directory,
    # not a scanner for arbitrary public Minecraft servers.
    result = []
    for code, room in rooms.items():
        if not is_world_room(room) or not room.get('started'):
            continue
        host = clients.get(room.get('host'))
        if not host or host.get('room') != code:
            continue
        java_names = []
        for pid in room.get('members', []):
            jp = java_players.get(pid)
            if jp and not getattr(jp, 'closed', False):
                java_names.append(jp.name)
        if not java_names:
            continue
        result.append({
            'code': code,
            'world_id': room.get('world_id', ''),
            'world_name': room.get('world_name', 'BoxCraft World'),
            'mode': room.get('mode', 'survival'),
            'player_count': len(room.get('members', [])),
            'max_players': MAX_CLIENTS,
            'java_player_count': len(java_names),
            'java_players': java_names,
            'players': [p.get('name', 'Player') for p in room_list(room)],
            'status': 'Minecraft Java players online'
        })
    return result


def save_worlds():
    global save_dirty, last_save_ms
    saved = []
    for room in rooms.values():
        if not is_world_room(room):
            continue
        saved.append({'code': room['code'], 'game': 'world', 'seed': room['seed'],
                      'mode': room['mode'], 'world_name': room['world_name'],
                      'world_id': room.get('world_id', make_world_id()),
                      'world_time': room.get('world_time', 0.25),
                      'blocks': [[k, v] for k, v in room['blocks'].items()][:MAX_BLOCK_EDITS],
                      'drops': room.get('drops', [])[:32],
                      'player_data': room.get('player_data', {}),
                      'updated': room.get('updated', wall_stamp())})
    saved.sort(key=lambda item: int(item.get('updated', 0)))
    saved = saved[-MAX_SAVED_WORLDS:]
    try:
        with open(SAVE_TEMP, 'w') as f:
            f.write(json.dumps({'version': 1, 'worlds': saved}))
            try:
                f.flush()
            except Exception:
                pass
        try:
            os.remove(SAVE_FILE)
        except Exception:
            pass
        os.rename(SAVE_TEMP, SAVE_FILE)
        save_dirty = False
        last_save_ms = now_ms()
        print('World saves written:', len(saved))
        gc.collect()
        return True
    except Exception as e:
        print('World save failed:', e)
        try:
            os.remove(SAVE_TEMP)
        except Exception:
            pass
        return False


def load_worlds():
    try:
        with open(SAVE_FILE, 'r') as f:
            payload = json.loads(f.read())
        saved = payload.get('worlds', []) if isinstance(payload, dict) else []
        if not isinstance(saved, list):
            return
        for item in saved[-MAX_SAVED_WORLDS:]:
            try:
                code = str(item.get('code', '')).upper()[:6]
                seed = str(item.get('seed', '12345'))[:40]
                mode = item.get('mode', 'survival')
                if len(code) != 6 or code in rooms or mode not in ('creative', 'survival'):
                    continue
                room = {'code': code, 'game': 'world', 'host': 0, 'members': [],
                        'started': True, 'persistent': True,
                        'blocks': parse_saved_blocks(item.get('blocks', [])),
                        'drops': item.get('drops', [])[:32] if isinstance(item.get('drops', []), list) else [],
                        'world_time': float(item.get('world_time', 0.25)) % 1.0,
                        'seed': seed, 'mode': mode,
                        'world_name': str(item.get('world_name', 'My BoxCraft World'))[:24],
                        'world_id': str(item.get('world_id', make_world_id()))[:32],
                        'player_data': item.get('player_data', {}) if isinstance(item.get('player_data'), dict) else {},
                        'terrain_chunks': {}, 'terrain_chunk_order': [],
                        'updated': int(item.get('updated', wall_stamp())),
                        'last_clock_save': now_ms()}
                rooms[code] = room
            except Exception:
                pass
        if rooms:
            print('Restored saved worlds:', len(rooms))
        gc.collect()
    except OSError:
        print('No saved worlds yet.')
    except Exception as e:
        print('World restore skipped:', e)


async def send(client, obj):
    if client.get('closed'):
        return
    try:
        data = pack(obj)
        n = len(data)
        if n > MAX_MESSAGE:
            return
        if n < 126:
            header = bytes((0x81, n))
        else:
            header = bytes((0x81, 126, (n >> 8) & 255, n & 255))
        client['writer'].write(header + data)
        await client['writer'].drain()
    except Exception:
        await close_client(client)


async def broadcast(room, obj, except_pid=None):
    for pid in room['members'][:]:
        if pid != except_pid:
            if pid in clients:
                await send(clients[pid], obj)
            elif pid in java_players:
                jp = java_players.get(pid)
                if jp:
                    await jp.send_room_event(obj)


async def close_client(c):
    if c.get('closed'):
        return
    c['closed'] = True
    pid = c['id']
    code = c.get('room')
    if code in rooms:
        room = rooms[code]
        store_player_record(room, c)
        if pid in room['members']:
            room['members'].remove(pid)
        if pid in java_players:
            del java_players[pid]
        if not room['members'] and not is_world_room(room):
            del rooms[code]
        elif room['members']:
            if room['host'] == pid:
                room['host'] = room['members'][0]
            await broadcast(room, room_update(room))
        if is_world_room(room):
            mark_dirty()
    clients.pop(pid, None)
    try:
        c['writer'].close()
        await c['writer'].wait_closed()
    except Exception:
        pass
    gc.collect()


async def close_java_player(jp):
    pid = jp.socket_id
    if pid in java_players:
        del java_players[pid]
    # Find associated room
    for code, room in rooms.items():
        if pid in room['members']:
            room['members'].remove(pid)
            if room['host'] == pid and room['members']:
                room['host'] = room['members'][0]
            elif not room['members'] and not is_world_room(room):
                del rooms[code]
                break
            await broadcast(room, room_update(room))
            if is_world_room(room):
                mark_dirty()
            break
    try:
        if hasattr(jp.writer, 'close'):
            jp.writer.close()
    except Exception:
        pass


async def leave_room(c):
    code = c.get('room')
    if code in rooms:
        room = rooms[code]
        store_player_record(room, c)
        if c['id'] in room['members']:
            room['members'].remove(c['id'])
        c['room'] = None
        if not room['members'] and not is_world_room(room):
            del rooms[code]
        else:
            if room['host'] == c['id']:
                room['host'] = room['members'][0] if room['members'] else 0
            if room['members']:
                await broadcast(room, room_update(room))
        if is_world_room(room):
            mark_dirty()


def ensure_room_capacity():
    if len(rooms) < MAX_ROOMS:
        return True
    candidates = []
    for code, room in rooms.items():
        if is_world_room(room) and not room['members']:
            candidates.append((int(room.get('updated', 0)), code))
    if candidates:
        candidates.sort()
        del rooms[candidates[0][1]]
        mark_dirty()
        return len(rooms) < MAX_ROOMS
    return False


def parse_position(p, current):
    result = dict(current)
    for key in ('x', 'z'):
        try:
            value = float(p.get(key, result[key]))
            if -MAX_COORD <= value <= MAX_COORD:
                result[key] = value
        except Exception:
            pass
    try:
        value = float(p.get('y', result['y']))
        if WORLD_MIN_Y <= value <= WORLD_MAX_Y + 2:
            result['y'] = value
    except Exception:
        pass
    for key in ('yaw', 'pitch'):
        try:
            value = float(p.get(key, result[key]))
            if -7.0 <= value <= 7.0:
                result[key] = value
        except Exception:
            pass
    for key, default, maximum in (('health', 20, 20), ('hunger', 20, 20),
                                  ('selected', 0, 8), ('held', 0, MAX_BLOCK_ID),
                                  ('offhand', 0, MAX_BLOCK_ID)):
        try:
            result[key] = max(0, min(maximum, int(p.get(key, result.get(key, default)))))
        except Exception:
            pass
    result['dead'] = bool(p.get('dead', result.get('dead', False)))
    return result


async def start_room(c, data):
    if not ensure_room_capacity():
        await send(c, {'t': 'room_error', 'message': 'Pico server room limit reached.'})
        return
    game = data.get('game', 'survival')
    allowed_games = ('creative', 'survival', 'world', 'parkour', 'bedwars', 'skyblock',
                     'oneblock', 'pvp', 'spleef', 'hide_seek')
    if game not in allowed_games:
        game = 'survival'
    game = str(game)[:20]
    mode = data.get('mode', 'survival')
    if mode not in ('creative', 'survival'):
        mode = 'survival'
    requested_seed = str(data.get('seed', '12345')).strip()[:40]
    if not requested_seed or requested_seed.lower() in ('random', 'new', 'auto'):
        requested_seed = make_seed()
    code = make_code()
    room = {'code': code, 'game': game, 'host': c['id'], 'members': [c['id']],
            'started': False, 'persistent': game == 'world',
            'blocks': parse_saved_blocks(data.get('saved_blocks', [])),
            'drops': [], 'world_time': 0.25, 'seed': requested_seed,
            'mode': mode if game == 'world' else game,
            'world_name': str(data.get('world_name', 'My BoxCraft World'))[:24],
            'world_id': make_world_id(), 'player_data': {},
            'terrain_chunks': {}, 'terrain_chunk_order': [], 'updated': wall_stamp(),
            'last_clock_save': now_ms()}
    rooms[code] = room
    c['room'] = code
    c['ready'] = game != 'world'
    c['name'] = clean_name(data.get('name', 'Player'))
    c['skin'] = clean_skin(data.get('skin', 'classic'))
    c['inventory'] = empty_inventory()
    c['offhand'] = {'id': 0, 'count': 0}
    c['restored'] = False
    saved_player = data.get('saved_player')
    if is_world_room(room) and c.get('key') and isinstance(saved_player, dict):
        saved_p = saved_player.get('p', {})
        if isinstance(saved_p, dict):
            c['p'] = parse_position(saved_p, c['p'])
        c['inventory'] = parse_inventory(saved_player.get('inventory'))
        saved_offhand = saved_player.get('offhand', {})
        if isinstance(saved_offhand, dict):
            try:
                oid = max(0, min(MAX_BLOCK_ID, int(saved_offhand.get('id', 0))))
                oc = max(0, min(64, int(saved_offhand.get('count', 0))))
                c['offhand'] = {'id': oid if oc else 0, 'count': oc}
            except Exception:
                pass
        room_time = saved_player.get('worldTime')
        try:
            if room_time is not None:
                room['world_time'] = float(room_time) % 1.0
        except Exception:
            pass
        c['restored'] = True
        store_player_record(room, c)
    metadata = room_metadata(room)
    payload = {'t': 'room_created', 'code': code, 'game': game, 'seed': room['seed'],
               'mode': room['mode'], 'world_name': room['world_name'], 'started': False,
               'players': room_list(room), 'status': 'Waiting for players'}
    payload.update(metadata)
    await send(c, payload)
    if is_world_room(room):
        mark_dirty()


async def handle(c, d):
    t = d.get('t', '')
    if t == 'hello':
        c['name'] = clean_name(d.get('n', c['name']))
        c['skin'] = clean_skin(d.get('skin', c['skin']))
        c['key'] = clean_player_key(d.get('key', c.get('key', '')))
        await send(c, {'t': 'hi', 'id': c['id'], 'version': VERSION})
        return
    if t == 'minecraft_worlds_list':
        await send(c, {'t': 'minecraft_worlds',
                       'worlds': list_minecraft_player_worlds(),
                       'server_version': VERSION})
        return
    if t == 'room_create':
        await leave_room(c)
        await start_room(c, d)
        return
    if t == 'room_join':
        code = str(d.get('code', '')).upper()[:6]
        room = rooms.get(code)
        if not room:
            await send(c, {'t': 'room_error', 'message': 'That game code was not found.'})
            return
        if len(room['members']) >= MAX_CLIENTS:
            await send(c, {'t': 'room_error', 'message': 'That room is full (maximum %d players).' % MAX_CLIENTS})
            return
        await leave_room(c)
        room['members'].append(c['id'])
        if room['host'] not in room['members']:
            room['host'] = c['id']
        c['room'] = code
        c['ready'] = bool(room['started'] and room['game'] == 'world')
        c['name'] = clean_name(d.get('name', c['name']))
        c['skin'] = clean_skin(d.get('skin', c['skin']))
        if is_world_room(room):
            restore_player_record(room, c)
            # Players joining through the Java-world browser should appear
            # beside an online Java player (unless their saved position was
            # restored), rather than spawning at an unrelated default point.
            if d.get('source') == 'minecraft_world_browser' and not c.get('restored'):
                spawn_pos = None
                for member_id in room.get('members', []):
                    jp = java_players.get(member_id)
                    if jp and not getattr(jp, 'closed', False):
                        spawn_pos = jp.position
                        break
                if spawn_pos is None:
                    host_client = clients.get(room.get('host'))
                    if host_client and host_client.get('room') == code:
                        spawn_pos = host_client.get('p', {})
                if isinstance(spawn_pos, dict):
                    c['p']['x'] = float(spawn_pos.get('x', 0.0)) + 1.5
                    c['p']['y'] = float(spawn_pos.get('y', 25.0))
                    c['p']['z'] = float(spawn_pos.get('z', 0.0)) + 1.5
                    c['p']['yaw'] = float(spawn_pos.get('yaw', 0.0))
                    c['p']['pitch'] = float(spawn_pos.get('pitch', 0.0))
        await send(c, room_update(room))
        if room['game'] == 'world' and room['started']:
            await send(c, world_start_payload(room, c))
        await broadcast(room, room_update(room))
        return

    code = c.get('room')
    room = rooms.get(code) if code else None
    if t == 'room_leave':
        await leave_room(c)
        await send(c, {'t': 'world_left'})
        return
    if not room:
        return

    if t == 'chunk_data_part':
        # Only the room host may upload terrain generated by the actual browser engine.
        if not is_world_room(room) or not room.get('started') or c['id'] != room.get('host'):
            return
        transfer = clean_player_key(d.get('transfer', ''))
        try:
            cx, cz = int(d.get('cx')), int(d.get('cz'))
            min_y, height = int(d.get('min_y')), int(d.get('height'))
            block_count = int(d.get('block_count'))
            part, total = int(d.get('part')), int(d.get('total'))
        except Exception:
            return
        chunk_format = str(d.get('format', ''))
        piece = d.get('data', '')
        if (not transfer or abs(cx * 16) > MAX_COORD or abs(cz * 16) > MAX_COORD or
                min_y != WORLD_MIN_Y or height != (WORLD_MAX_Y - WORLD_MIN_Y + 1) or
                block_count != 16 * height * 16 or chunk_format != 'boxcraft-rle8-v1' or
                total < 1 or total > MAX_CHUNK_PARTS or part < 0 or part >= total or
                not isinstance(piece, str) or len(piece) > MAX_CHUNK_PART_SIZE or
                any(ch not in 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=' for ch in piece)):
            return
        uploads = c.setdefault('chunk_uploads', {})
        upload = uploads.get(transfer)
        if upload is None:
            if len(uploads) >= 2:
                oldest = next(iter(uploads))
                del uploads[oldest]
            upload = {'cx': cx, 'cz': cz, 'min_y': min_y, 'height': height,
                      'block_count': block_count, 'format': chunk_format,
                      'total': total, 'parts': [None] * total, 'size': 0}
            uploads[transfer] = upload
        if (upload['cx'] != cx or upload['cz'] != cz or upload['total'] != total or
                upload['min_y'] != min_y or upload['height'] != height or
                upload['block_count'] != block_count):
            del uploads[transfer]
            return
        if upload['parts'][part] is None:
            upload['parts'][part] = piece
            upload['size'] += len(piece)
        if upload['size'] > MAX_TERRAIN_CHUNK_B64:
            del uploads[transfer]
            return
        if all(value is not None for value in upload['parts']):
            encoded = ''.join(upload['parts'])
            try:
                raw = ubinascii.a2b_base64(encoded)
                if len(raw) < 2 or len(raw) > MAX_TERRAIN_RLE_BYTES or len(raw) % 2:
                    raise ValueError('bad RLE byte length')
                block_total = 0
                for index in range(0, len(raw), 2):
                    run_length = raw[index]
                    block_id = raw[index + 1]
                    if run_length < 1 or block_id > MAX_BLOCK_ID:
                        raise ValueError('invalid RLE pair')
                    block_total += run_length
                    if block_total > block_count:
                        raise ValueError('RLE expands beyond one chunk')
                if block_total != block_count:
                    raise ValueError('RLE did not expand to one complete chunk')
            except Exception as exc:
                print('[WORLD] Rejected malformed terrain chunk:', exc)
                del uploads[transfer]
                return
            key = '%d,%d' % (cx, cz)
            cache = room.setdefault('terrain_chunks', {})
            order = room.setdefault('terrain_chunk_order', [])
            cache[key] = {'cx': cx, 'cz': cz, 'min_y': min_y, 'height': height,
                          'block_count': block_count, 'format': chunk_format, 'rle': encoded}
            if key in order:
                order.remove(key)
            order.append(key)
            while len(order) > MAX_TERRAIN_CHUNKS:
                expired = order.pop(0)
                cache.pop(expired, None)
            del uploads[transfer]
            print('[WORLD] Cached BoxCraft terrain chunk', key,
                  'Base64 chars:', len(encoded), 'room:', room['code'])
            await send(c, {'t': 'chunk_data_ack', 'transfer': transfer,
                           'cx': cx, 'cz': cz, 'encoded_chars': len(encoded)})
        return

    if t == 'room_ready':
        c['ready'] = bool(d.get('ready'))
        await broadcast(room, room_update(room))
    elif t == 'room_start':
        if c['id'] != room['host']:
            return
        room['started'] = True
        if room['game'] == 'world':
            room['updated'] = wall_stamp()
            for member_id in room['members'][:]:
                member = clients.get(member_id)
                if member:
                    await send(member, world_start_payload(room, member))
            mark_dirty()
        else:
            await broadcast(room, {'t': 'match_start', 'code': room['code'],
                                   'game': room['game'], 'players': room_list(room)})
    elif t == 'pos3d':
        p = d.get('p', {})
        if isinstance(p, dict):
            c['p'] = parse_position(p, c['p'])
            if isinstance(p.get('inventory'), list):
                next_inventory = parse_inventory(p.get('inventory'))
                if next_inventory != c.get('inventory'):
                    c['inventory'] = next_inventory
            off = p.get('offhandItem')
            if isinstance(off, dict):
                try:
                    off_id = max(0, min(MAX_BLOCK_ID, int(off.get('id', 0))))
                    off_count = max(0, min(64, int(off.get('count', 0))))
                    c['offhand'] = {'id': off_id if off_count else 0, 'count': off_count}
                except Exception:
                    pass
            c['last_seen'] = now_ms()
        await broadcast(room, {'t': 'player_update', 'players': room_players(room)}, c['id'])
        if is_world_room(room) and c.get('key'):
            if elapsed(now_ms(), c.get('last_player_save', 0)) >= PLAYER_SAVE_INTERVAL_MS:
                store_player_record(room, c)
                c['last_player_save'] = now_ms()
                mark_dirty()
    elif t == 'block_set':
        try:
            x, y, z, block = int(d['x']), int(d['y']), int(d['z']), int(d['block'])
            previous = int(d.get('previous', 0))
            if (abs(x) > MAX_COORD or abs(z) > MAX_COORD or
                    y < WORLD_MIN_Y or y > WORLD_MAX_Y or
                    block < 0 or block > MAX_BLOCK_ID):
                await send(c, {'t': 'block_reject', 'x': x, 'y': y, 'z': z,
                               'block': previous, 'reason': 'Block edit outside world limits.'})
                return
            key = '%d,%d,%d' % (x, y, z)
            if key not in room['blocks'] and len(room['blocks']) >= MAX_BLOCK_EDITS:
                await send(c, {'t': 'block_reject', 'x': x, 'y': y, 'z': z,
                               'block': previous, 'reason': 'World edit storage is full.'})
                return
            room['blocks'][key] = block
            terrain_key = '%d,%d' % (x // 16, z // 16)
            room.get('terrain_chunks', {}).pop(terrain_key, None)
            if terrain_key in room.get('terrain_chunk_order', []):
                room['terrain_chunk_order'].remove(terrain_key)
            room['updated'] = wall_stamp()
            await broadcast(room, {'t': 'block_set', 'id': c['id'],
                                   'x': x, 'y': y, 'z': z, 'block': block}, c['id'])
            if is_world_room(room):
                mark_dirty()
        except Exception:
            await send(c, {'t': 'error', 'message': 'Invalid block edit.'})
    elif t == 'item_drop':
        drop = d.get('drop', {})
        if not isinstance(drop, dict) or len(room.get('drops', [])) >= 32:
            return
        try:
            uid = ''.join(ch for ch in str(drop.get('uid', ''))[:48] if is_ascii_alnum(ch) or ch in '-_')
            item_id = int(drop.get('id', 0))
            count = max(1, min(64, int(drop.get('count', 1))))
            x, y, z = float(drop.get('x', 0)), float(drop.get('y', 0)), float(drop.get('z', 0))
            if (not uid or item_id < 1 or item_id > MAX_BLOCK_ID or
                    abs(x) > MAX_COORD or abs(z) > MAX_COORD or
                    y < WORLD_MIN_Y or y > WORLD_MAX_Y + 2):
                return
            if any(existing.get('uid') == uid for existing in room.get('drops', [])):
                return
            record = {'uid': uid, 'id': item_id, 'count': count, 'x': x, 'y': y, 'z': z}
            room.setdefault('drops', []).append(record)
            await broadcast(room, {'t': 'item_drop', 'drop': record}, c['id'])
            if is_world_room(room):
                mark_dirty()
        except Exception:
            pass
    elif t == 'item_pickup':
        uid = str(d.get('uid', ''))[:48]
        drops = room.get('drops', [])
        found = None
        for index in range(len(drops)):
            if drops[index].get('uid') == uid:
                found = index
                break
        if found is None:
            await send(c, {'t': 'item_pickup_denied', 'uid': uid})
            return
        drop = drops[found]
        dx = c['p']['x'] - float(drop.get('x', 0))
        dy = c['p']['y'] - float(drop.get('y', 0))
        dz = c['p']['z'] - float(drop.get('z', 0))
        if dx * dx + dy * dy + dz * dz > 25.0:
            await send(c, {'t': 'item_pickup_denied', 'uid': uid})
            return
        drops.pop(found)
        await broadcast(room, {'t': 'item_pickup', 'uid': uid, 'by': c['id']})
        if is_world_room(room):
            mark_dirty()
    elif t == 'world_time':
        return
    elif t == 'inventory_update':
        inv = d.get('inventory')
        if isinstance(inv, list):
            c['inventory'] = parse_inventory(inv)
            await send(c, {'t': 'inventory_update', 'inventory': c['inventory']})
    elif t == 'world_hit':
        target = str(d.get('target', ''))
        try:
            target_id = int(target)
        except Exception:
            return
        if target_id in room['members']:
            if target_id in clients:
                await send(clients[target_id], {'t': 'world_hit', 'id': c['id'], 'target': str(target_id),
                                                'name': c['name'], 'damage': 1})
            elif target_id in java_players:
                jp = java_players.get(target_id)
                if jp:
                    await jp.send_chat_message(json.dumps({'t': 'world_hit', 'id': c['id'],
                                                           'target': str(target_id),
                                                           'name': c['name'], 'damage': 1}))
    elif t == 'match_event':
        await broadcast(room, {'t': 'match_event', 'event': str(d.get('event', ''))[:32],
                               'data': d.get('data', {})}, c['id'])
    elif t == 'match_state':
        await broadcast(room, {'t': 'match_state', 'id': c['id'], 'p': d.get('p', {})}, c['id'])
    elif t == 'client':
        handle_client_message(d)


# ============== Minecraft Java Protocol Bridge ==============
# This preview implements protocol 763 status/login and limited Play-state entry.
# It serializes the current browser-exported terrain into five Java chunks and
# synchronizes a limited set of player/block updates. It is not full vanilla Java
# gameplay, dynamic world streaming, or the future persistent Main World system.

MC_MAX_PACKET_SIZE = 1024 * 1024


def mc_encode_varint(value):
    value = int(value)
    if value < 0:
        value &= 0xffffffff
    out = bytearray()
    while True:
        part = value & 0x7f
        value >>= 7
        if value:
            out.append(part | 0x80)
        else:
            out.append(part)
            break
    return bytes(out)


def mc_encode_string(value):
    data = str(value).encode('utf-8')
    return mc_encode_varint(len(data)) + data


async def mc_read_varint(reader):
    value = 0
    for index in range(5):
        part = await read_exact(reader, 1)
        if part is None:
            return None
        byte = part[0]
        value |= (byte & 0x7f) << (7 * index)
        if not (byte & 0x80):
            return value
    raise ValueError('Minecraft VarInt is too long')


async def mc_read_packet(reader):
    packet_length = await mc_read_varint(reader)
    if packet_length is None:
        return None
    if packet_length < 1 or packet_length > MC_MAX_PACKET_SIZE:
        raise ValueError('Invalid Minecraft packet length: %d' % packet_length)
    return await read_exact(reader, packet_length)


async def mc_write_packet(writer, packet_id, payload=b''):
    # Minecraft framing is: VarInt(frame length) + VarInt(packet ID) + payload.
    body = mc_encode_varint(packet_id) + payload
    writer.write(mc_encode_varint(len(body)) + body)
    await writer.drain()


async def mc_send_status(writer):
    status = {
        'version': {'name': '1.20.1', 'protocol': MC_PROTOCOL_VERSION},
        'players': {'max': MAX_CLIENTS, 'online': 0, 'sample': []},
        'description': {'text': 'BoxCraft Pico 10.1.1 Java World Preview'}
    }
    payload = mc_encode_string(json.dumps(status))
    await mc_write_packet(writer, MC_PACKET_IDS['STATUS_RESPONSE'], payload)


async def mc_send_login_disconnect(writer, reason):
    # Login Disconnect uses a JSON text component encoded as a protocol String.
    payload = mc_encode_string(json.dumps({'text': str(reason)}))
    await mc_write_packet(writer, MC_PACKET_IDS['LOGIN_DISCONNECT'], payload)


async def mc_handle_status(reader, writer):
    while mc_server_running:
        packet = await mc_read_packet(reader)
        if packet is None:
            return
        packet_reader = ProtocolReader(packet)
        packet_id = packet_reader.read_varint()

        if packet_id == MC_PACKET_IDS['STATUS_REQUEST']:
            await mc_send_status(writer)
        elif packet_id == MC_PACKET_IDS['STATUS_PING']:
            # Pong echoes the exact 8-byte timestamp from the ping packet.
            ping_data = packet[packet_reader.offset:]
            if len(ping_data) != 8:
                raise ValueError('Invalid status ping payload')
            await mc_write_packet(writer, MC_PACKET_IDS['STATUS_PONG'], ping_data)
            return
        else:
            return


def mc_parse_login_username(packet):
    """Read the username from a protocol-763 Login Start packet.

    Protocol 763 Login Start is packet ID 0, a username String, and a
    16-byte UUID. We only need the username at this stage. Treat the UUID
    and any extension bytes as opaque trailing data so a harmless difference
    in the trailing fields cannot make username decoding fail.
    """
    data = bytes(packet)
    if not data:
        raise ValueError('empty Login Start packet')

    def read_varint_at(buf, pos):
        value = 0
        for index in range(5):
            if pos >= len(buf):
                raise ValueError('truncated VarInt at byte %d' % pos)
            byte = buf[pos]
            pos += 1
            value |= (byte & 0x7f) << (7 * index)
            if not (byte & 0x80):
                return value, pos
        raise ValueError('VarInt longer than five bytes')

    def parse_username_at(buf, pos, label):
        name_length, pos = read_varint_at(buf, pos)
        if name_length < 1 or name_length > 16:
            raise ValueError('%s username byte length is %d (expected 1..16)' %
                             (label, name_length))
        end = pos + name_length
        if end > len(buf):
            raise ValueError('%s username is truncated: need %d bytes, have %d' %
                             (label, name_length, len(buf) - pos))
        raw_name = buf[pos:end]
        try:
            name = raw_name.decode('utf-8')
        except Exception as exc:
            raise ValueError('%s username is not valid UTF-8: %s' % (label, exc))
        if not name or any(ord(char) < 33 or ord(char) == 127 for char in name):
            raise ValueError('%s username is empty or contains control characters' % label)
        trailing = len(buf) - end
        return clean_name(name), trailing

    standard_error = None
    # Normal packet body includes the packet ID VarInt (0x00).
    try:
        packet_id, offset = read_varint_at(data, 0)
        if packet_id != MC_PACKET_IDS['LOGIN_START']:
            raise ValueError('packet ID is %d, expected 0' % packet_id)
        name, trailing = parse_username_at(data, offset, 'standard')
        if trailing not in (0, 16):
            print('[MC] Login Start note: %d trailing bytes after username; '
                  'preserving them as opaque UUID/extension data.' % trailing)
        print('[MC] Login Start decoded: standard packet; username:', name,
              'trailing bytes:', trailing)
        return name
    except Exception as exc:
        standard_error = exc

    # Defensive compatibility path for packet payloads passed without ID.
    try:
        name, trailing = parse_username_at(data, 0, 'payload-only')
        print('[MC] Login Start decoded using payload-only form; username:', name,
              'trailing bytes:', trailing)
        return name
    except Exception as fallback_error:
        raise ValueError('standard packet parse failed (%s); payload-only parse failed (%s)' %
                         (standard_error, fallback_error))


# ============== Java 1.20.1 world preview ==============
import struct
# This deliberately supports protocol 763 only. It exports the five chunks
# around the browser host and translates the core BoxCraft terrain blocks.
MC_DIM_MIN_Y = -112
MC_DIM_HEIGHT = 192
MC_DIM_SECTIONS = MC_DIM_HEIGHT // 16
MC_CHUNK_BLOCKS = 16 * 161 * 16
MC_PLAY_KEEPALIVE_OUT = 0x23
MC_PLAY_KEEPALIVE_IN = 0x12
MC_PLAY_CHUNK_DATA = 0x24
MC_PLAY_UPDATE_LIGHT = 0x27
MC_PLAY_JOIN_GAME = 0x28
MC_PLAY_PLAYER_INFO = 0x3A
MC_PLAY_POSITION = 0x3C
MC_PLAY_SPAWN_POSITION = 0x50
MC_PLAY_UPDATE_TIME = 0x5E
MC_PLAY_SYSTEM_CHAT = 0x64
MC_PLAY_NAMED_PLAYER_SPAWN = 0x03
MC_PLAY_BLOCK_CHANGE = 0x0A
MC_PLAY_ENTITY_TELEPORT = 0x68
MC_PLAY_ENTITY_DESTROY = 0x3E
MC_PLAY_PLAYER_REMOVE = 0x39
MC_PLAY_VIEW_POSITION = 0x4E
MC_PLAY_BLOCK_CHANGE = 0x0A
MC_PLAY_INTERACT = 0x26
MC_PLAY_EDIT_BLOCK = 0x2F

# Accurate basic mappings for the main terrain blocks in BoxCraft 9.0.
# Unsupported custom/utility blocks become stone in this preview; they are
# not falsely advertised as having identical Minecraft behaviour.
MC_BOX_TO_STATE = {
    0: 0,   # air
    1: 8,   # grass_block
    2: 9,   # dirt
    3: 1,   # stone
    7: 33,  # bedrock
}

# Reverse mapping: Minecraft state ID to BoxCraft block ID
MC_STATE_TO_BOX = {v: k for k, v in MC_BOX_TO_STATE.items()}

def mc_block_state(box_id):
    try:
        return MC_BOX_TO_STATE.get(int(box_id), 1 if int(box_id) else 0)
    except Exception:
        return 1


def mc_state_to_box_id(state_id):
    """Convert Minecraft block state ID back to BoxCraft block ID."""
    return MC_STATE_TO_BOX.get(int(state_id), 1)  # Default to stone for unknown


def mc_nbt_name(value):
    raw = str(value).encode('utf-8')
    return struct.pack('!H', len(raw)) + raw


def mc_nbt_tag(tag_id, name, payload):
    return bytes((tag_id,)) + mc_nbt_name(name) + payload


def mc_nbt_string_payload(value):
    raw = str(value).encode('utf-8')
    return struct.pack('!H', len(raw)) + raw


def mc_nbt_string(name, value):
    return mc_nbt_tag(8, name, mc_nbt_string_payload(value))


def mc_nbt_int(name, value):
    return mc_nbt_tag(3, name, struct.pack('!i', int(value)))


def mc_nbt_byte(name, value):
    return mc_nbt_tag(1, name, struct.pack('!b', int(value)))


def mc_nbt_float(name, value):
    return mc_nbt_tag(5, name, struct.pack('!f', float(value)))


def mc_nbt_double(name, value):
    return mc_nbt_tag(6, name, struct.pack('!d', float(value)))


def mc_nbt_compound_payload(tags):
    return b''.join(tags) + b'\x00'


def mc_nbt_compound(name, tags):
    return b'\x0a' + mc_nbt_name(name) + mc_nbt_compound_payload(tags)


def mc_nbt_list(name, element_type, items):
    return (b'\x09' + mc_nbt_name(name) + bytes((element_type,)) +
            struct.pack('!i', len(items)) + b''.join(items))


def mc_nbt_registry(registry_type, entries):
    entry_payloads = []
    for name, numeric_id, element_tags in entries:
        entry_payloads.append(mc_nbt_compound_payload([
            mc_nbt_string('name', name),
            mc_nbt_int('id', numeric_id),
            mc_nbt_compound('element', element_tags)
        ]))
    return mc_nbt_compound(registry_type, [
        mc_nbt_string('type', registry_type),
        mc_nbt_list('value', 10, entry_payloads)
    ])


def mc_chat_type_element(chat_key, chat_parameters, narration_key, narration_parameters=None):
    if narration_parameters is None:
        narration_parameters = chat_parameters
    chat = mc_nbt_compound('chat', [
        mc_nbt_string('translation_key', chat_key),
        mc_nbt_list('parameters', 8, [mc_nbt_string_payload(x) for x in chat_parameters])
    ])
    narration = mc_nbt_compound('narration', [
        mc_nbt_string('translation_key', narration_key),
        mc_nbt_list('parameters', 8, [mc_nbt_string_payload(x) for x in narration_parameters])
    ])
    return [chat, narration]


def mc_build_dimension_codec():
    uniform_light = mc_nbt_compound('monster_spawn_light_level', [
        mc_nbt_string('type', 'minecraft:uniform'),
        mc_nbt_compound('value', [
            mc_nbt_int('min_inclusive', 0), mc_nbt_int('max_inclusive', 7)
        ])
    ])
    dimension = [
        mc_nbt_byte('piglin_safe', 0),
        mc_nbt_byte('natural', 1),
        mc_nbt_float('ambient_light', 0.0),
        mc_nbt_string('infiniburn', '#minecraft:infiniburn_overworld'),
        mc_nbt_byte('respawn_anchor_works', 0),
        mc_nbt_byte('has_skylight', 1),
        mc_nbt_byte('bed_works', 1),
        mc_nbt_string('effects', 'minecraft:overworld'),
        mc_nbt_byte('has_raids', 1),
        mc_nbt_int('logical_height', MC_DIM_HEIGHT),
        mc_nbt_double('coordinate_scale', 1.0),
        mc_nbt_int('min_y', MC_DIM_MIN_Y),
        mc_nbt_byte('has_ceiling', 0),
        mc_nbt_byte('ultrawarm', 0),
        mc_nbt_int('height', MC_DIM_HEIGHT),
        uniform_light,
        mc_nbt_int('monster_spawn_block_light_limit', 0),
    ]
    dimension_registry = mc_nbt_registry('minecraft:dimension_type', [
        ('minecraft:overworld', 0, dimension)
    ])

    effects = mc_nbt_compound('effects', [
        mc_nbt_int('sky_color', 7907327),
        mc_nbt_int('water_fog_color', 329011),
        mc_nbt_int('fog_color', 12638463),
        mc_nbt_int('water_color', 4159204),
        mc_nbt_compound('mood_sound', [
            mc_nbt_int('tick_delay', 6000),
            mc_nbt_double('offset', 2.0),
            mc_nbt_string('sound', 'minecraft:ambient.cave'),
            mc_nbt_int('block_search_extent', 8),
        ])
    ])
    plains = [
        mc_nbt_string('precipitation', 'rain'),
        mc_nbt_float('temperature', 0.8),
        mc_nbt_float('downfall', 0.4),
        effects,
    ]
    biome_registry = mc_nbt_registry('minecraft:worldgen/biome', [
        ('minecraft:plains', 0, plains)
    ])

    chat_entries = [
        ('minecraft:chat', 0, mc_chat_type_element(
            'chat.type.text', ['sender', 'content'],
            'chat.type.text.narrate', ['sender', 'content'])),
        ('minecraft:say_command', 1, mc_chat_type_element(
            'chat.type.announcement', ['sender', 'content'],
            'chat.type.announcement', ['sender', 'content'])),
        ('minecraft:msg_command_incoming', 2, mc_chat_type_element(
            'commands.message.display.incoming', ['sender', 'content'],
            'commands.message.display.incoming', ['sender', 'content'])),
        ('minecraft:msg_command_outgoing', 3, mc_chat_type_element(
            'commands.message.display.outgoing', ['target', 'content'],
            'commands.message.display.outgoing', ['target', 'content'])),
        ('minecraft:team_msg_command_incoming', 4, mc_chat_type_element(
            'chat.type.team.text', ['target', 'sender', 'content'],
            'chat.type.team.text', ['target', 'sender', 'content'])),
        ('minecraft:team_msg_command_outgoing', 5, mc_chat_type_element(
            'chat.type.team.sent', ['target', 'sender', 'content'],
            'chat.type.team.sent', ['target', 'sender', 'content'])),
        ('minecraft:emote_command', 6, mc_chat_type_element(
            'chat.type.emote', ['sender', 'content'],
            'chat.type.emote', ['sender', 'content'])),
    ]
    chat_registry = mc_nbt_registry('minecraft:chat_type', chat_entries)
    return b'\x0a' + b'\x00\x00' + dimension_registry + biome_registry + chat_registry + b'\x00'


MC_DIMENSION_CODEC = None

def mc_get_dimension_codec():
    global MC_DIMENSION_CODEC
    if MC_DIMENSION_CODEC is None:
        MC_DIMENSION_CODEC = mc_build_dimension_codec()
    return MC_DIMENSION_CODEC


def mc_offline_uuid(name, unique_id=None):
    seed = ('OfflinePlayer:' + str(name) if unique_id is None else
            'BoxCraft:' + str(unique_id) + ':' + str(name)).encode('utf-8')
    digest = bytearray(uhashlib.sha1(seed).digest()[:16])
    digest[6] = (digest[6] & 0x0f) | 0x30
    digest[8] = (digest[8] & 0x3f) | 0x80
    return bytes(digest)


def mc_angle(value):
    try:
        return int(float(value) * 256.0 / 360.0) & 0xff
    except Exception:
        return 0


def mc_pack_block_position(x, y, z):
    """Pack Minecraft block position (x, y, z) into 64-bit big-endian format.
    Format: x (bits 38-63), z (bits 12-37), y (bits 0-11)"""
    # Convert to unsigned 26-bit for x and z, 12-bit for y
    # Handle negative numbers using two's complement
    ux = int(x) & 0x3ffffff
    uz = int(z) & 0x3ffffff
    uy = int(y) & 0xfff
    value = (ux << 38) | (uz << 12) | uy
    return struct.pack('!Q', value)


def mc_unpack_block_position(data):
    """Decode Minecraft packed block position (64-bit) back to x, y, z.
    MC format: x (bits 38-63), z (bits 12-37), y (bits 0-11)"""
    try:
        value = struct.unpack('!Q', data)[0]
        x = value >> 38
        z = (value >> 12) & 0x3ffffff
        y = value & 0xfff
        # Handle negative coordinates using two's complement
        if x >= (1 << 25):
            x -= (1 << 26)
        if y >= (1 << 11):
            y -= (1 << 12)
        if z >= (1 << 25):
            z -= (1 << 26)
        return x, y, z
    except Exception:
        return 0, 0, 0


def mc_pack_long_array(values):
    out = bytearray()
    for value in values:
        out.extend(struct.pack('!Q', int(value) & 0xffffffffffffffff))
    return bytes(out)


def mc_pack_9bit_heightmap(values):
    per_long = 64 // 9
    packed = [0] * ((len(values) + per_long - 1) // per_long)
    for index, value in enumerate(values):
        packed[index // per_long] |= (int(value) & 0x1ff) << ((index % per_long) * 9)
    return packed


def mc_build_heightmaps(values):
    packed = mc_pack_9bit_heightmap(values)
    long_payload = struct.pack('!i', len(packed)) + mc_pack_long_array(packed)
    return (b'\x0a\x00\x00' +
            mc_nbt_tag(12, 'MOTION_BLOCKING', long_payload) +
            mc_nbt_tag(12, 'WORLD_SURFACE', long_payload) + b'\x00')


def mc_decode_boxcraft_rle(chunk):
    encoded = chunk.get('rle', '')
    raw = ubinascii.a2b_base64(encoded)
    if not raw or len(raw) > MAX_TERRAIN_RLE_BYTES or len(raw) % 2:
        raise ValueError('bad cached terrain RLE')
    decoded = bytearray(MC_CHUNK_BLOCKS)
    cursor = 0
    for pos in range(0, len(raw), 2):
        run = raw[pos]
        block = raw[pos + 1]
        if run < 1 or block > MAX_BLOCK_ID or cursor + run > MC_CHUNK_BLOCKS:
            raise ValueError('invalid cached terrain RLE run')
        decoded[cursor:cursor + run] = bytes((block,)) * run
        cursor += run
    if cursor != MC_CHUNK_BLOCKS:
        raise ValueError('cached terrain RLE is incomplete')
    return decoded


def mc_build_section(decoded, section_index):
    # BoxCraft RLE order is y, z, x. MC chunk section order is the same.
    section_blocks = bytearray(4096)
    section_y = MC_DIM_MIN_Y + section_index * 16
    non_air = 0
    palette = []
    palette_index = {}
    local_indices = bytearray(4096)
    for index in range(4096):
        local_y = index // 256
        src_y = section_y + local_y - WORLD_MIN_Y
        if 0 <= src_y < (WORLD_MAX_Y - WORLD_MIN_Y + 1):
            src_index = src_y * 256 + (index % 256)
            box_id = decoded[src_index]
        else:
            box_id = 0
        state = mc_block_state(box_id)
        if state:
            non_air += 1
        palette_pos = palette_index.get(state)
        if palette_pos is None:
            palette_pos = len(palette)
            palette_index[state] = palette_pos
            palette.append(state)
        local_indices[index] = palette_pos

    bits = max(4, (len(palette) - 1).bit_length())
    out = bytearray(struct.pack('!h', non_air))
    out.append(bits)
    out.extend(mc_encode_varint(len(palette)))
    for state in palette:
        out.extend(mc_encode_varint(state))
    entries_per_long = 64 // bits
    long_count = (4096 + entries_per_long - 1) // entries_per_long
    packed = [0] * long_count
    mask = (1 << bits) - 1
    for index, value in enumerate(local_indices):
        packed[index // entries_per_long] |= (value & mask) << ((index % entries_per_long) * bits)
    out.extend(mc_encode_varint(long_count))
    out.extend(mc_pack_long_array(packed))
    # All BoxCraft chunks use the plains biome for this first Java preview.
    out.append(0)  # single-valued biome palette
    out.extend(mc_encode_varint(1))  # palette contains one biome
    out.extend(mc_encode_varint(0))  # plains biome registry ID
    out.extend(mc_encode_varint(0))  # no data array for a single-valued palette
    return bytes(out)


def mc_build_chunk_payload(cx, cz, chunk):
    decoded = mc_decode_boxcraft_rle(chunk)
    height_values = [0] * 256
    heightmap_base = WORLD_MIN_Y - MC_DIM_MIN_Y
    for column in range(256):
        for y_index in range(WORLD_MAX_Y - WORLD_MIN_Y, -1, -1):
            if decoded[y_index * 256 + column] != 0:
                height_values[column] = heightmap_base + y_index + 1
                break
    heightmaps = mc_build_heightmaps(height_values)
    sections = bytearray()
    for section_index in range(MC_DIM_SECTIONS):
        sections.extend(mc_build_section(decoded, section_index))
    del decoded

    out = bytearray(struct.pack('!ii', int(cx), int(cz)))
    out.extend(heightmaps)
    out.extend(mc_encode_varint(len(sections)))
    out.extend(sections)
    out.extend(mc_encode_varint(0))  # no block entities

    # Protocol 763 light masks: twelve world sections plus two boundary slots.
    mask = (1 << (MC_DIM_SECTIONS + 2)) - 1
    out.extend(mc_encode_varint(1))
    out.extend(struct.pack('!Q', mask))  # sky-light mask
    out.extend(mc_encode_varint(0))     # block-light mask
    out.extend(mc_encode_varint(0))     # empty sky-light mask
    out.extend(mc_encode_varint(1))
    out.extend(struct.pack('!Q', mask))  # empty block-light mask
    out.extend(mc_encode_varint(MC_DIM_SECTIONS + 2))
    full_sky = bytes((0xff,)) * 2048
    for _ in range(MC_DIM_SECTIONS + 2):
        out.extend(mc_encode_varint(len(full_sky)))
        out.extend(full_sky)
    out.extend(mc_encode_varint(0))  # no block-light arrays
    return bytes(out)


async def mc_send_chunk(writer, cx, cz, chunk):
    payload = mc_build_chunk_payload(cx, cz, chunk)
    await mc_write_packet(writer, MC_PLAY_CHUNK_DATA, payload)
    del payload
    gc.collect()


class MCJavaPlayer:
    def __init__(self, pid, name, writer, room, position, yaw=0.0, pitch=0.0):
        self.socket_id = pid
        self.name = clean_name(name)
        self.writer = writer
        self.room = room
        self.position = {'x': float(position.get('x', 0.0)),
                         'y': float(position.get('y', 25.0)),
                         'z': float(position.get('z', 0.0))}
        self.yaw = float(yaw)
        self.pitch = float(pitch)
        self.health = 20
        self.last_seen = now_ms()
        self.uuid = mc_offline_uuid(self.name)
        self.seen_entities = {}
        self.closed = False
        self.teleport_id = 1
        self.keepalive_task = None
        self.resource_pack_status = None

    async def send_chat_message(self, message):
        try:
            payload = mc_encode_string(str(message)) + b'\x00'
            await mc_write_packet(self.writer, MC_PLAY_SYSTEM_CHAT, payload)
        except Exception:
            self.closed = True

    async def send_player_info_and_spawn(self, entity):
        try:
            pid = int(entity.get('id', 0))
            if pid == self.socket_id:
                return
            name = clean_name(entity.get('name', 'Player'))[:16]
            uuid = mc_offline_uuid(name, pid)
            profile = (uuid + mc_encode_string(name) + mc_encode_varint(0) +
                       mc_encode_varint(0) + b'\x01' + mc_encode_varint(0))
            # Add Player + game mode + listed + latency actions.
            await mc_write_packet(self.writer, MC_PLAY_PLAYER_INFO, b'\x1d' +
                                  mc_encode_varint(1) + profile)
            p = entity
            spawn = (mc_encode_varint(pid) + uuid +
                     struct.pack('!ddd', float(p.get('x', 0)), float(p.get('y', 0)), float(p.get('z', 0))) +
                     bytes((mc_angle(p.get('yaw', 0)), mc_angle(p.get('pitch', 0)))))
            await mc_write_packet(self.writer, MC_PLAY_NAMED_PLAYER_SPAWN, spawn)
            self.seen_entities[pid] = uuid
        except Exception as exc:
            print('[MC] Could not spawn remote player:', exc)

    async def send_entity_teleport(self, entity):
        pid = int(entity.get('id', 0))
        payload = (mc_encode_varint(pid) +
                   struct.pack('!ddd', float(entity.get('x', 0)), float(entity.get('y', 0)), float(entity.get('z', 0))) +
                   bytes((mc_angle(entity.get('yaw', 0)), mc_angle(entity.get('pitch', 0)), 1)))
        await mc_write_packet(self.writer, MC_PLAY_ENTITY_TELEPORT, payload)

    async def update_entities(self, entities):
        now = {}
        for entity in entities:
            try:
                pid = int(entity.get('id', 0))
                if pid == self.socket_id:
                    continue
                now[pid] = entity
                if pid in self.seen_entities:
                    await self.send_entity_teleport(entity)
                else:
                    await self.send_player_info_and_spawn(entity)
            except Exception:
                pass
        removed = [pid for pid in self.seen_entities if pid not in now]
        if removed:
            await mc_write_packet(self.writer, MC_PLAY_ENTITY_DESTROY,
                                  mc_encode_varint(len(removed)) +
                                  b''.join(mc_encode_varint(pid) for pid in removed))
            uuids = [self.seen_entities[pid] for pid in removed]
            await mc_write_packet(self.writer, MC_PLAY_PLAYER_REMOVE,
                                  mc_encode_varint(len(uuids)) + b''.join(uuids))
            for pid in removed:
                self.seen_entities.pop(pid, None)

    async def send_room_event(self, obj):
        kind = obj.get('t') if isinstance(obj, dict) else None
        try:
            if kind == 'player_update':
                await self.update_entities(obj.get('players', []))
            elif kind == 'block_set':
                payload = (mc_pack_block_position(obj.get('x', 0), obj.get('y', 0), obj.get('z', 0)) +
                           mc_encode_varint(mc_block_state(obj.get('block', 0))))
                await mc_write_packet(self.writer, MC_PLAY_BLOCK_CHANGE, payload)
            elif kind == 'world_time':
                world_time = int(float(obj.get('time', 0.25)) * 24000)
                await mc_write_packet(self.writer, MC_PLAY_UPDATE_TIME,
                                      struct.pack('!qq', 0, world_time))
        except Exception as exc:
            print('[MC] Room event send failed:', exc)
            self.closed = True


def mc_find_world_for_java():
    candidates = []
    for code, room in rooms.items():
        if not is_world_room(room) or not room.get('started'):
            continue
        host = clients.get(room.get('host'))
        if not host or host.get('room') != code:
            continue
        position = host.get('p', {})
        cx = int(float(position.get('x', 0)) // 16)
        cz = int(float(position.get('z', 0)) // 16)
        chunks = room.get('terrain_chunks', {})
        targets = [(cx, cz), (cx + 1, cz), (cx - 1, cz), (cx, cz + 1), (cx, cz - 1)]
        if all('%d,%d' % target in chunks for target in targets):
            candidates.append((room, host, targets))
    if len(candidates) == 1:
        return candidates[0]
    if not candidates:
        raise ValueError('Start one BoxCraft browser world as host and wait until all five nearby terrain chunks have synced to the Pico.')
    raise ValueError('More than one active BoxCraft world is available. Leave only one world running for the Java preview.')


async def mc_send_login_success(writer, name, uuid):
    payload = uuid + mc_encode_string(name) + mc_encode_varint(0)
    await mc_write_packet(writer, 0x02, payload)


async def mc_send_join_game(writer, pid, room):
    import struct
    gm = 1 if room.get('mode') == 'creative' else 0
    payload = (struct.pack('!iBBb', int(pid), 0, gm, -1) +
               mc_encode_varint(1) + mc_encode_string('minecraft:overworld') +
               mc_get_dimension_codec() +
               mc_encode_string('minecraft:overworld') +
               mc_encode_string('minecraft:overworld') +
               struct.pack('!q', 0) +
               mc_encode_varint(MAX_CLIENTS) +
               mc_encode_varint(2) + mc_encode_varint(2) +
               b'\x00\x01\x00\x00' + b'\x00' + mc_encode_varint(0))
    await mc_write_packet(writer, MC_PLAY_JOIN_GAME, payload)


async def mc_send_resource_pack(writer, url, hash_val):
    """Send Minecraft Java 1.20.1 clientbound Resource Pack Send (Play 0x40)."""
    # Protocol 763 field order: URL, SHA-1, forced, optional prompt component.
    # The pack is optional during this preview so a download problem does not
    # disconnect a player. The SHA-1 is the checksum of the raw ZIP file.
    payload = (mc_encode_string(url) +
               mc_encode_string(hash_val) +
               b'\x00' +  # forced = false
               b'\x00')  # prompt component absent
    await mc_write_packet(writer, 0x40, payload)


async def mc_send_initial_java_world(writer, jp, room, host, targets):
    x = float(host['p'].get('x', 0.0))
    y = float(host['p'].get('y', 25.0))
    z = float(host['p'].get('z', 0.0))
    yaw = float(host['p'].get('yaw', 0.0))
    pitch = float(host['p'].get('pitch', 0.0))
    cx, cz = int(x // 16), int(z // 16)
    await mc_write_packet(writer, MC_PLAY_VIEW_POSITION,
                          mc_encode_varint(cx) + mc_encode_varint(cz))
    # Set the Java player at the browser host's current position.
    jp.position = {'x': x, 'y': y, 'z': z}
    jp.yaw = yaw
    jp.pitch = pitch
    pos_payload = (struct.pack('!dddffB', x, y, z, yaw, pitch, 0) +
                   mc_encode_varint(jp.teleport_id))
    await mc_write_packet(writer, MC_PLAY_POSITION, pos_payload)
    spawn_y = int(y - 1)
    spawn_payload = mc_pack_block_position(int(x), spawn_y, int(z)) + struct.pack('!f', yaw)
    await mc_write_packet(writer, MC_PLAY_SPAWN_POSITION, spawn_payload)
    await mc_write_packet(writer, MC_PLAY_UPDATE_TIME,
                          struct.pack('!qq', 0, int(float(room.get('world_time', 0.25)) * 24000)))

    # Centre first, then all four cardinal neighbours; this allows the client
    # to build a visible central chunk instead of leaving it isolated.
    chunks = room.get('terrain_chunks', {})
    for chunk_x, chunk_z in targets:
        key = '%d,%d' % (chunk_x, chunk_z)
        chunk = chunks.get(key)
        if not chunk:
            raise ValueError('The host moved while Java chunks were being prepared. Retry the Java connection.')
        await mc_send_chunk(writer, chunk_x, chunk_z, chunk)

    await mc_write_packet(writer, 0x34, b'\x00' + struct.pack('!ff', 0.05, 0.1))
    await mc_write_packet(writer, 0x57, struct.pack('!f', 20.0) + mc_encode_varint(20) + struct.pack('!f', 5.0))


async def mc_java_keepalive_loop(jp):
    while not jp.closed:
        try:
            token = time.ticks_ms()
            await mc_write_packet(jp.writer, MC_PLAY_KEEPALIVE_OUT, struct.pack('!q', int(token)))
        except Exception:
            jp.closed = True
            break
        await asyncio.sleep_ms(10000)


async def mc_java_play_loop(reader, jp):
    while not jp.closed and mc_server_running:
        packet = await mc_read_packet(reader)
        if packet is None:
            break
        jp.last_seen = now_ms()
        pr = ProtocolReader(packet)
        packet_id = pr.read_varint()
        if packet_id == 0x00:  # teleport confirm
            continue
        if packet_id == 0x24:  # resource-pack response (protocol 763)
            status = pr.read_varint()
            labels = {0: 'successfully loaded', 1: 'declined', 2: 'failed to download',
                      3: 'accepted', 4: 'downloaded'}
            jp.resource_pack_status = status
            print('[MC] Resource pack status for', jp.name, ':', labels.get(status, 'status ' + str(status)))
            continue
        if packet_id == MC_PLAY_KEEPALIVE_IN:
            continue
        if packet_id == 0x14:  # player position
            try:
                x, y, z = pr.read_double(), pr.read_double(), pr.read_double()
                if pr.offset < len(pr.data): pr.read_byte()
                jp.position = {'x': max(-MAX_COORD, min(MAX_COORD, x)),
                               'y': max(WORLD_MIN_Y, min(WORLD_MAX_Y + 2, y)),
                               'z': max(-MAX_COORD, min(MAX_COORD, z))}
            except Exception:
                continue
        elif packet_id == 0x15:  # player position + rotation
            try:
                x, y, z = pr.read_double(), pr.read_double(), pr.read_double()
                yaw, pitch = pr.read_float(), pr.read_float()
                if pr.offset < len(pr.data): pr.read_byte()
                jp.position = {'x': max(-MAX_COORD, min(MAX_COORD, x)),
                               'y': max(WORLD_MIN_Y, min(WORLD_MAX_Y + 2, y)),
                               'z': max(-MAX_COORD, min(MAX_COORD, z))}
                jp.yaw, jp.pitch = yaw, pitch
            except Exception:
                continue
        elif packet_id == 0x16:  # rotation only
            try:
                jp.yaw, jp.pitch = pr.read_float(), pr.read_float()
                if pr.offset < len(pr.data): pr.read_byte()
            except Exception:
                continue
        elif packet_id == 0x17:  # on-ground only
            pass
        elif packet_id == 0x0A:  # block change (from another player)
            try:
                block_pos = pr.read_bytes(8)
                block_state = pr.read_varint()
                x, y, z = mc_unpack_block_position(block_pos)
                box_id = mc_state_to_box_id(block_state)
                await broadcast(jp.room, {'t': 'block_set', 'x': x, 'y': y, 'z': z, 'block': box_id})
            except Exception:
                pass
        # Keep browser players informed of the Java player's latest position.
        await broadcast(jp.room, {'t': 'player_update', 'players': room_players(jp.room)})


async def mc_handle_login(reader, writer, protocol_version, server_address=''):
    global next_java_pid
    if protocol_version != MC_PROTOCOL_VERSION:
        await mc_send_login_disconnect(writer, 'BoxCraft Java preview currently supports Minecraft 1.20.1 only (protocol 763).')
        return
    packet = await mc_read_packet(reader)
    if packet is None:
        return
    try:
        player_name = mc_parse_login_username(packet)
    except Exception as exc:
        print('[MC] Could not parse Login Start:', exc)
        await mc_send_login_disconnect(writer, 'BoxCraft could not parse your Login Start packet.')
        return

    jp = None
    try:
        if len(clients) + len(java_players) >= MAX_CLIENTS:
            raise ValueError('The Pico player limit is currently full.')
        room, host, targets = mc_find_world_for_java()
        if len(room.get('members', [])) >= MAX_CLIENTS:
            raise ValueError('That BoxCraft world is full. The Pico preview supports four players total.')
        pid = next_java_pid
        next_java_pid += 1
        host_pos = host.get('p', {})
        jp = MCJavaPlayer(pid, player_name, writer, room, host_pos,
                          host_pos.get('yaw', 0), host_pos.get('pitch', 0))
        java_players[pid] = jp
        room['members'].append(pid)

        await mc_send_login_success(writer, player_name, jp.uuid)
        await mc_send_join_game(writer, pid, room)
        # Send resource pack for custom textures
        await mc_send_resource_pack(writer, RESOURCE_PACK_URL, RESOURCE_PACK_HASH)
        # Feature Flags is required by the 1.20.1 play protocol.
        await mc_write_packet(writer, 0x6B, mc_encode_varint(1) + mc_encode_string('minecraft:vanilla'))
        await mc_send_initial_java_world(writer, jp, room, host, targets)
        await jp.update_entities(room_players(room))
        await broadcast(room, room_update(room))
        await broadcast(room, {'t': 'player_update', 'players': room_players(room)})
        print('[MC] Java player entered BoxCraft world:', player_name, 'room:', room['code'])

        jp.keepalive_task = asyncio.create_task(mc_java_keepalive_loop(jp))
        await mc_java_play_loop(reader, jp)
    except Exception as exc:
        print('[MC] Java world entry failed:', exc)
        if jp is None:
            try:
                await mc_send_login_disconnect(writer, str(exc))
            except Exception:
                pass
    finally:
        if jp:
            jp.closed = True
            if jp.keepalive_task:
                try:
                    jp.keepalive_task.cancel()
                except Exception:
                    pass
            await close_java_player(jp)
            if jp.room:
                await broadcast(jp.room, {'t': 'player_update', 'players': room_players(jp.room)})

async def handle_java_client(reader, writer):
    global mc_server_running
    print('[MC] Java TCP client connected')
    try:
        # The very first packet must be Handshake (packet ID 0).
        packet = await mc_read_packet(reader)
        if packet is None:
            return
        packet_reader = ProtocolReader(packet)
        handshake_id = packet_reader.read_varint()
        if handshake_id != MC_PACKET_IDS['HANDSHAKE']:
            print('[MC] Rejected connection: first packet was not Handshake')
            return

        protocol_version = packet_reader.read_varint()
        _server_address = packet_reader.read_string()
        # Handshake contains a two-byte unsigned big-endian port.
        if packet_reader.offset + 2 > len(packet_reader.data):
            raise ValueError('Handshake is missing the server port')
        server_port = (packet_reader.data[packet_reader.offset] << 8) | packet_reader.data[packet_reader.offset + 1]
        packet_reader.offset += 2
        next_state = packet_reader.read_varint()

        if next_state == 1:
            await mc_handle_status(reader, writer)
        elif next_state == 2:
            await mc_handle_login(reader, writer, protocol_version, _server_address)
        else:
            print('[MC] Unsupported handshake state:', next_state, 'port:', server_port)
    except Exception as exc:
        print('[MC] Protocol error:', exc)
    finally:
        print('[MC] Java TCP client disconnected')
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass


async def mc_server_handler(reader, writer):
    await handle_java_client(reader, writer)


async def start_mc_server():
    global mc_server, mc_server_running
    if mc_server_running:
        return True
    try:
        mc_server = await asyncio.start_server(mc_server_handler, '0.0.0.0', MC_PORT, backlog=2)
        mc_server_running = True
        print('[MC] Minecraft Java 1.20.1 world-preview listener on port', MC_PORT)
        print('[MC] Java 1.20.1 world preview enabled; five browser-exported chunks required.')
        return True
    except Exception as exc:
        mc_server_running = False
        print('Could not start Minecraft server:', exc)
        return False


# ============== HTTP/WebSocket Server ==============

async def read_exact(reader, count):
    chunks = bytearray()
    while len(chunks) < count:
        part = await reader.read(count - len(chunks))
        if not part:
            return None
        chunks.extend(part)
    return bytes(chunks)


async def read_frame(reader):
    h = await read_exact(reader, 2)
    if h is None or len(h) != 2:
        return None
    b1, b2 = h[0], h[1]
    opcode = b1 & 15
    length = b2 & 127
    if length == 126:
        ext = await read_exact(reader, 2)
        if ext is None or len(ext) != 2:
            return None
        length = (ext[0] << 8) | ext[1]
    elif length == 127:
        return None
    if length > MAX_MESSAGE:
        return None
    mask = b''
    if b2 & 128:
        mask = await read_exact(reader, 4)
        if mask is None or len(mask) != 4:
            return None
    payload = await read_exact(reader, length)
    if payload is None or len(payload) != length:
        return None
    if mask:
        payload = bytes(payload[i] ^ mask[i & 3] for i in range(length))
    return opcode, payload


def content_type(path):
    if path.endswith('.html'): return 'text/html; charset=utf-8'
    if path.endswith('.js'): return 'text/javascript; charset=utf-8'
    if path.endswith('.json'): return 'application/json; charset=utf-8'
    if path.endswith('.svg'): return 'image/svg+xml'
    if path.endswith('.css'): return 'text/css; charset=utf-8'
    if path.endswith('.wasm'): return 'application/wasm'
    if path.endswith('.png'): return 'image/png'
    if path.endswith('.jpg') or path.endswith('.jpeg'): return 'image/jpeg'
    if path.endswith('.webp'): return 'image/webp'
    if path.endswith('.zip'): return 'application/zip'
    if path.endswith('.csv'): return 'text/csv; charset=utf-8'
    return 'application/octet-stream'


async def send_http(writer, status, content_type_value, body):
    reason = 'OK' if status == 200 else 'Not Found' if status == 404 else 'Service Unavailable'
    header = ('HTTP/1.1 %d %s\r\nContent-Type: %s\r\nContent-Length: %d\r\n'
              'Cache-Control: no-store\r\nConnection: close\r\n\r\n') % (
                  status, reason, content_type_value, len(body))
    writer.write(header.encode() + body)
    await writer.drain()


async def serve_static(path, writer):
    try:
        path = path.split('?', 1)[0].split('#', 1)[0]
        if path == '/' or path == '':
            path = '/index.html'
        if not path.startswith('/') or '..' in path or '\\' in path or '\x00' in path:
            raise OSError('bad path')
        relative = path.lstrip('/')
        if not relative or relative.startswith('.'):
            raise OSError('bad path')
        if relative == 'health':
            body = json.dumps({'ok': True, 'version': VERSION, 'clients': len(clients),
                               'java_clients': len(java_players), 'rooms': len(rooms),
                               'free_heap': gc.mem_free(),
                               'saved_worlds': sum(1 for r in rooms.values() if is_world_room(r)),
                               'minecraft_player_worlds': len(list_minecraft_player_worlds()),
                               'cached_terrain_chunks': sum(len(r.get('terrain_chunks', {})) for r in rooms.values())}).encode()
            await send_http(writer, 200, 'application/json; charset=utf-8', body)
            return
        # The Minecraft resource pack is already a ZIP archive. Serve it raw;
        # all normal website assets continue to use .gz + Content-Encoding: gzip.
        raw_zip = relative == 'resource-packs/boxcraft-java-1.20.1.zip'
        disk_path = 'www/' + relative if raw_zip else 'www/' + relative + '.gz'
        st = os.stat(disk_path)
        size = st[6]
        ctype = content_type(relative)
        cache_control = 'no-cache' if relative == 'index.html' else 'public, max-age=3600'
        if raw_zip:
            header = ('HTTP/1.1 200 OK\r\n'
                      'Content-Type: %s\r\n'
                      'Content-Length: %d\r\n'
                      'Cache-Control: %s\r\n'
                      'Connection: close\r\n'
                      'X-Content-Type-Options: nosniff\r\n\r\n') % (ctype, size, cache_control)
        else:
            header = ('HTTP/1.1 200 OK\r\n'
                      'Content-Type: %s\r\n'
                      'Content-Encoding: gzip\r\n'
                      'Content-Length: %d\r\n'
                      'Cache-Control: %s\r\n'
                      'Connection: close\r\n'
                      'X-Content-Type-Options: nosniff\r\n\r\n') % (ctype, size, cache_control)
        writer.write(header.encode())
        await writer.drain()
        with open(disk_path, 'rb') as f:
            while True:
                chunk = f.read(1024)
                if not chunk:
                    break
                writer.write(chunk)
                await writer.drain()
    except Exception:
        try:
            body = b'BoxCraft file not found. The www folder was not found.'
            await send_http(writer, 404, 'text/plain; charset=utf-8', body)
        except Exception:
            pass


async def ws_client(reader, writer):
    global next_pid
    c = None
    try:
        request = await reader.readline()
        if not request or not request.startswith(b'GET '):
            writer.close()
            await writer.wait_closed()
            return
        path = request.split(b' ')[1]
        headers = {}
        while True:
            line = await reader.readline()
            if not line or line in (b'\r\n', b'\n'):
                break
            if b':' in line:
                k, v = line.split(b':', 1)
                headers[k.strip().lower()] = v.strip()
        is_websocket = (path == b'/ws' and b'websocket' in headers.get(b'upgrade', b'').lower())
        if not is_websocket:
            try:
                requested = path.decode('utf-8')
            except Exception:
                requested = '/'
            await serve_static(requested, writer)
            writer.close()
            try:
                await writer.wait_closed()
            except Exception:
                pass
            return
        key = headers.get(b'sec-websocket-key')
        if not key:
            writer.close()
            await writer.wait_closed()
            return
        digest = uhashlib.sha1(key + b'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest()
        accept = ubinascii.b2a_base64(digest).strip()
        writer.write(b'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + b'\r\n\r\n')
        await writer.drain()
        if len(clients) + len(java_players) >= MAX_CLIENTS:
            writer.write(b'\x88\x02\x03\xf3')
            await writer.drain()
            writer.close()
            await writer.wait_closed()
            return
        pid = next_pid
        next_pid += 1
        c = {'id': pid, 'reader': reader, 'writer': writer, 'name': 'Player',
             'skin': 'classic', 'key': '', 'room': None, 'ready': False,
             'closed': False, 'last_seen': now_ms(), 'last_player_save': 0,
             'inventory': empty_inventory(), 'offhand': {'id': 0, 'count': 0},
             'restored': False, 'chunk_uploads': {},
             'restored': False, 'p': {'x': 0.0, 'y': 25.0, 'z': 0.5, 'yaw': 0.0, 'pitch': 0.0,
                 'health': 20, 'hunger': 20, 'dead': False,
                 'selected': 0, 'held': 0, 'offhand': 0}}
        clients[pid] = c
        await send(c, {'t': 'hi', 'id': pid, 'version': VERSION})
        while not c['closed']:
            frame = await read_frame(reader)
            if frame is None:
                break
            opcode, payload = frame
            if opcode == 8:
                break
            if opcode == 9:
                writer.write(bytes((0x8A, len(payload))) + payload)
                await writer.drain()
                continue
            if opcode != 1:
                continue
            try:
                data = json.loads(payload.decode())
                if isinstance(data, dict):
                    await handle(c, data)
            except Exception as e:
                await send(c, {'t': 'error', 'message': 'Invalid message.'})
            gc.collect()
    except Exception as e:
        print('WS client error:', e)
    finally:
        if c:
            await close_client(c)
        else:
            try:
                writer.close()
                await writer.wait_closed()
            except Exception:
                pass


# ============== Server Lifecycle ==============

async def start_boxcraft_server():
    global http_server, server_running
    if server_running:
        return True
    try:
        gc.collect()
        http_server = await asyncio.start_server(ws_client, '0.0.0.0', PORT)
        server_running = True
        await start_mc_server()
        led_on()
        print("BoxCraft SERVER ON - LED ON")
        print("Website: http://192.168.4.1:%d/" % PORT)
        print("WebSocket: ws://192.168.4.1:%d/ws" % PORT)
        print("Minecraft Java 1.20.1 preview: tcp://192.168.4.1:%d" % MC_PORT)
        return True
    except Exception as exc:
        http_server = None
        server_running = False
        led_off()
        print("Could not start BoxCraft server:", exc)
        return False


async def stop_boxcraft_server():
    global http_server, mc_server, server_running, mc_server_running
    if not server_running:
        return

    print("BoxCraft SERVER STOPPING...")
    server_running = False
    mc_server_running = False
    if mc_server is not None:
        try:
            mc_server.close()
            await mc_server.wait_closed()
        except Exception as exc:
            print("MC listener shutdown warning:", exc)
        mc_server = None

    if http_server is not None:
        try:
            http_server.close()
            await http_server.wait_closed()
        except Exception as exc:
            print("Listener shutdown warning:", exc)
        http_server = None

    for client in list(clients.values()):
        try:
            await close_client(client)
        except Exception as exc:
            print("Client shutdown warning:", exc)

    for jp in list(java_players.values()):
        try:
            await close_java_player(jp)
        except Exception:
            pass

    if save_dirty:
        save_worlds()
    led_off()
    gc.collect()
    print("BoxCraft SERVER OFF - LED OFF")
    print("Wi-Fi access point remains available; press BOOTSEL to turn the server on again.")


async def toggle_boxcraft_server():
    if server_running:
        await stop_boxcraft_server()
    else:
        await start_boxcraft_server()


async def bootsel_toggle_loop():
    last_raw = False
    stable_pressed = False
    raw_changed_at = now_ms()

    while True:
        raw_pressed = read_bootsel()
        now = now_ms()

        if raw_pressed != last_raw:
            last_raw = raw_pressed
            raw_changed_at = now
        elif raw_pressed != stable_pressed and elapsed(now, raw_changed_at) >= BOOTSEL_DEBOUNCE_MS:
            stable_pressed = raw_pressed
            if stable_pressed:
                print("BOOTSEL pressed - toggling BoxCraft server.")
                await toggle_boxcraft_server()

        await asyncio.sleep_ms(BOOTSEL_POLL_MS)


async def save_loop():
    global save_dirty
    while True:
        await asyncio.sleep_ms(1000)
        if save_dirty and elapsed(now_ms(), save_dirty_at) >= SAVE_DEBOUNCE_MS:
            save_worlds()
        gc.collect()


async def world_clock_loop():
    while True:
        await asyncio.sleep_ms(1000)
        for room in list(rooms.values()):
            if not server_running or not is_world_room(room) or not room.get('started') or not room['members']:
                continue
            room['world_time'] = (float(room.get('world_time', 0.25)) + 1.0 / WORLD_DAY_SECONDS) % 1.0
            ticks = room.get('clock_ticks', 0) + 1
            room['clock_ticks'] = ticks
            if ticks % 5 == 0:
                await broadcast(room, {'t': 'world_time', 'time': room['world_time']})
            if ticks % 60 == 0:
                room['updated'] = wall_stamp()
                mark_dirty()
        gc.collect()


async def watchdog():
    while True:
        await asyncio.sleep_ms(5000)
        now = now_ms()
        for pid in list(clients.keys()):
            c = clients.get(pid)
            if c and elapsed(now, c['last_seen']) > PLAYER_TIMEOUT_MS:
                if not c.get('is_java', False):
                    await close_client(c)
        for pid in list(java_players.keys()):
            jp = java_players.get(pid)
            if jp and elapsed(now, jp.last_seen if hasattr(jp, 'last_seen') else now_ms()) > PLAYER_TIMEOUT_MS:
                await close_java_player(jp)
        gc.collect()


def start_wifi():
    if WIFI_SSID:
        sta = network.WLAN(network.STA_IF)
        sta.active(True)
        sta.connect(WIFI_SSID, WIFI_PASSWORD)
        deadline = time.ticks_add(time.ticks_ms(), 15000)
        while not sta.isconnected() and time.ticks_diff(deadline, time.ticks_ms()) > 0:
            time.sleep_ms(250)
        if sta.isconnected():
            print('Wi-Fi connected:', sta.ifconfig()[0])
            return sta.ifconfig()[0]
        print('Station connection failed; starting BoxCraft AP')
    ap = network.WLAN(network.AP_IF)
    ap.active(True)
    ap_password = AP_PASSWORD
    if not ap_password:
        alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
        ap_password = ''.join(random.choice(alphabet) for _ in range(16))
        print('Access point password (device console only):', ap_password)
    try:
        ap.config(essid=AP_SSID, password=ap_password, authmode=3)
    except Exception:
        ap.config(essid=AP_SSID, password=ap_password)
    try:
        print('Access point:', ap.ifconfig()[0], 'SSID:', AP_SSID)
        return ap.ifconfig()[0]
    except Exception:
        return '192.168.4.1'


async def main():
    global bootsel_available
    setup_led()
    led_off()
    load_worlds()
    ip = start_wifi()
    gc.collect()
    print('BoxCraft Pico server', VERSION)
    print('Wi-Fi:', ip, 'SSID:', AP_SSID)
    print('Website when active: http://%s:%d/' % (ip, PORT))
    print('WebSocket when active: ws://%s:%d/ws' % (ip, PORT))
    print('Minecraft Java 1.20.1 preview when active: tcp://%s:%d' % (ip, MC_PORT))
    print('Health when active: http://%s:%d/health' % (ip, PORT))
    print('Free heap before server:', gc.mem_free())

    bootsel_available = setup_bootsel()
    asyncio.create_task(watchdog())
    asyncio.create_task(save_loop())
    asyncio.create_task(world_clock_loop())

    if bootsel_available:
        print('Portable mode: BoxCraft starts automatically on power-up.')
        print('Press and release BOOTSEL to turn the server OFF; press again to turn it ON.')
        asyncio.create_task(bootsel_toggle_loop())
    else:
        print('BOOTSEL polling unavailable; BoxCraft will run automatically without button toggling.')

    await start_boxcraft_server()

    while True:
        await asyncio.sleep_ms(10000)
        gc.collect()
        print('RAM free:', gc.mem_free(), 'server:', 'ON' if server_running else 'OFF',
              'WS clients:', len(clients), 'MC clients:', len(java_players), 'rooms:', len(rooms),
              'saved:', sum(1 for r in rooms.values() if is_world_room(r)))


def run_boxcraft():
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print('BoxCraft stopped from Thonny.')
    finally:
        led_off()


run_boxcraft()