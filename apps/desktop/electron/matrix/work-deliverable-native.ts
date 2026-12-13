import { nativeWorkDesign } from './work-design-native'

// Runs inside drive-import-native's isolated helper, sharing its fd-relative primitives.
export const nativeWorkPlacement = String.raw`
from contextlib import ExitStack
import fcntl, struct, unicodedata, zipfile, zlib
from xml.etree import ElementTree

WORK_MAX_BYTES = 8 * 1024 * 1024
WORK_OFFICE_MAX_BYTES = 32 * 1024 * 1024
WORK_OFFICE_MAX_ZIP_ENTRIES = 512
WORK_OFFICE_MAX_TOTAL_UNCOMPRESSED_BYTES = 64 * 1024 * 1024
WORK_OFFICE_MAX_XML_PART_BYTES = 8 * 1024 * 1024
WORK_OFFICE_MAX_BINARY_PART_BYTES = 32 * 1024 * 1024
WORK_OFFICE_MAX_PRINTER_SETTINGS_BYTES = 256 * 1024
WORK_OFFICE_CHUNK_BYTES = 64 * 1024
WORK_OFFICE_ALLOWED_COMPRESS_TYPES = {zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED}
WORK_PARTS = re.compile(
    r'(?:\[Content_Types\]\.xml|_rels/\.rels|docProps/(?:app|core)\.xml|docProps/thumbnail\.jpeg|'
    r'customXml/(?:_rels/item1\.xml\.rels|item1\.xml|itemProps1\.xml)|'
    r'word/(?:_rels/document\.xml\.rels|document\.xml|styles(?:WithEffects)?\.xml|'
    r'settings\.xml|webSettings\.xml|fontTable\.xml|numbering\.xml|theme/theme1\.xml))'
)
WORD = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
PPTX = '{http://schemas.openxmlformats.org/presentationml/2006/main}'
XLSX = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
TYPES = '{http://schemas.openxmlformats.org/package/2006/content-types}'
RELS = '{http://schemas.openxmlformats.org/package/2006/relationships}'
OFFICE_DOCUMENT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument'
MAIN_PART = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
PPTX_MAIN_PART = 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'
XLSX_MAIN_PART = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'
PPTX_PRINTER_SETTINGS_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.printerSettings'
XLSX_PRINTER_SETTINGS_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.printerSettings'
OFFICE_PRINTER_SETTINGS_NAME_RE = re.compile(r'printerSettings\d+\.bin')
PPTX_MEDIA_EXTS = {'.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.emf', '.wmf'}
XLSX_MEDIA_EXTS = {'.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'}
OFFICE_FORBIDDEN_SEGMENTS = {
    'embeddings', 'activex', 'externallinks', 'macrosheets', 'dialogsheets', 'vba',
    'querytables', 'webpublishitems'
}
OFFICE_FORBIDDEN_FILENAMES = {'connections.xml', 'connections.xml.rels'}
OFFICE_FORBIDDEN_CONTENT_TYPES = (
    'macroenabled', 'vbaproject', 'vbadata', 'activex', 'oleobject',
    'externallink', 'externallinkpath', 'macrosheet', 'dialogsheet',
    'connections', 'querytable', 'control', 'webpublish'
)
OFFICE_FORBIDDEN_REL_TYPES = (
    'oleobject', 'activex', '/control', '/ctrlprop', 'externallink', 'externallinkpath',
    '/connections', '/querytable', 'webpublish', 'vbaproject', 'attachedtemplate', '/frame', 'afchunk'
)
OFFICE_FORBIDDEN_ELEMENTS = {
    'oleobj', 'oleobject', 'oleobjects',
    'control', 'controls',
    'externalreference', 'externalreferences', 'externallink',
    'connections',
    'querytable', 'querytables', 'querytablepart', 'querytableparts',
    'webpublishing', 'webpublishitems', 'webpublishitem', 'webpublishobjects', 'webpublishobject',
    'altchunk'
}
OFFICE_XML_DTD_RE = re.compile(r'<!(?:doctype|entity)\b', re.IGNORECASE)

def work_part(part):
    return (
        type(part) is str and bool(part) and part == part.strip()
        and unicodedata.normalize('NFC', part) == part
        and not part.startswith('.') and len(os.fsencode(part)) <= 200
        and not any(ord(c) < 32 or ord(c) == 127 or c in '/\\:' for c in part)
    )

def work_parts(parts):
    if type(parts) is not list or not parts or not all(work_part(part) for part in parts):
        raise Refused('unavailable')
    return parts

def work_folder(folder):
    if type(folder) is not list:
        raise Refused('unavailable')
    if len(folder) == 3 and folder[0] == 'Agents' and folder[2] == 'deliverables' and work_part(folder[1]):
        return folder
    if (len(folder) == 4 and folder[0] == 'Projects' and folder[1] == 'Agents'
            and folder[3] == 'deliverables' and work_part(folder[2])):
        return folder
    raise Refused('unavailable')

def work_identity(fd):
    s = os.fstat(fd)
    return [s.st_dev, s.st_ino]

def work_hash(fd, parent, name, limit=WORK_MAX_BYTES):
    s = os.fstat(fd)
    if not stat.S_ISREG(s.st_mode) or s.st_nlink != 1 or not 0 < s.st_size <= limit: raise Changed()
    os.lseek(fd, 0, os.SEEK_SET)
    hasher = hashlib.sha256()
    total = 0
    with os.fdopen(os.dup(fd), 'rb') as stream:
        while True:
            chunk = stream.read(1024 * 1024)
            if not chunk: break
            total += len(chunk)
            if total > limit: raise Changed()
            hasher.update(chunk)
    if total != s.st_size: raise Changed()
    if identity(s) != identity(os.fstat(fd)) or identity(s) != identity(os.stat(name, dir_fd=parent, follow_symlinks=False)):
        raise Changed()
    return {'sha256':hasher.hexdigest(), 'size':s.st_size, 'dev':s.st_dev, 'ino':s.st_ino}

def validate_work_docx(fd):
    try:
        with os.fdopen(os.dup(fd), 'rb') as stream, zipfile.ZipFile(stream) as archive:
            parts = archive.infolist()
            names = {part.filename for part in parts}
            if (len(names) != len(parts) or len(parts) > 24 or
                sum(part.file_size for part in parts) > 8 * WORK_MAX_BYTES or
                not {'[Content_Types].xml', '_rels/.rels', 'word/document.xml'} <= names):
                raise ValueError()
            for part in parts:
                name = part.filename
                if not WORK_PARTS.fullmatch(name): raise ValueError()
                data = archive.read(part)
                if name.endswith('.jpeg'): continue
                xml = data.decode('utf-8')
                if '\0' in xml or '<!DOCTYPE' in xml or '<!ENTITY' in xml: raise ValueError()
                tree = ElementTree.fromstring(xml)
                if name == '[Content_Types].xml' and (
                    tree.tag != TYPES+'Types' or not any(
                        node.get('PartName') == '/word/document.xml' and node.get('ContentType') == MAIN_PART
                        for node in tree.findall(TYPES+'Override')
                    )
                ): raise ValueError()
                if name.endswith('.rels'):
                    if tree.tag != RELS+'Relationships' or any(
                        node.tag != RELS+'Relationship' or node.get('TargetMode', 'Internal') != 'Internal' or
                        any(c in node.get('Target', '') for c in ':\\%') for node in tree
                    ): raise ValueError()
                    if name == '_rels/.rels' and [
                        node.get('Target') for node in tree if node.get('Type') == OFFICE_DOCUMENT
                    ] != ['word/document.xml']: raise ValueError()
                if name == 'word/document.xml' and (
                    tree.tag != WORD+'document' or tree.find(WORD+'body') is None or
                    any(node.tag in {WORD+'fldSimple',WORD+'instrText',WORD+'delInstrText',WORD+'object',WORD+'altChunk'} for node in tree.iter())
                ): raise ValueError()
    except (ValueError, ElementTree.ParseError, zipfile.BadZipFile, RuntimeError, NotImplementedError):
        raise Refused('unavailable')

def safe_office_entry_name(name):
    if not name or '\0' in name or '\\' in name or name.startswith('/') or name.endswith('/'):
        return False
    segments = name.split('/')
    return not any(
        seg in ('', '.', '..') or any(ord(c) < 32 or ord(c) == 127 for c in seg)
        for seg in segments
    )

def office_part_kind(name, root_dir, media_exts):
    if not safe_office_entry_name(name):
        return None
    segments = name.split('/')
    lower_name = name.lower()
    lower_segments = [seg.lower() for seg in segments]
    if ('vbaproject' in lower_name or 'vbadata' in lower_name or
        lower_segments[-1] in OFFICE_FORBIDDEN_FILENAMES or
        any(seg in OFFICE_FORBIDDEN_SEGMENTS for seg in lower_segments)):
        return None
    if (segments[0] == root_dir and len(segments) == 3 and segments[1] == 'printerSettings' and
        OFFICE_PRINTER_SETTINGS_NAME_RE.fullmatch(segments[2])):
        return 'printer_settings'
    if lower_name.endswith('.bin'):
        return None
    if name == '[Content_Types].xml':
        return 'content_types'
    if name == '_rels/.rels':
        return 'rels'
    if segments[0] == 'docProps':
        if len(segments) == 2 and lower_name.endswith('.xml'):
            return 'xml'
        if len(segments) == 3 and segments[1] == '_rels' and lower_name.endswith('.rels'):
            return 'rels'
        if len(segments) == 2 and lower_name in ('docprops/thumbnail.jpeg', 'docprops/thumbnail.jpg', 'docprops/thumbnail.png'):
            return 'binary'
        return None
    if segments[0] == 'customXml':
        if lower_name.endswith('.xml'):
            return 'xml'
        if len(segments) >= 3 and segments[-2] == '_rels' and lower_name.endswith('.rels'):
            return 'rels'
        return None
    if segments[0] == root_dir:
        if len(segments) == 3 and segments[1] == 'media':
            _, ext = os.path.splitext(lower_name)
            if ext == '.svg':
                return 'svg'
            if ext in media_exts:
                return 'binary'
            return None
        if len(segments) >= 3 and segments[-2] == '_rels' and lower_name.endswith('.rels'):
            return 'rels'
        if len(segments) >= 2 and lower_name.endswith('.xml'):
            return 'xml'
    return None

def resolve_office_rel_target(rels_name, target, names):
    if (not target or '\0' in target or
        any(ord(c) < 32 or ord(c) == 127 or c in ':\\%?#' for c in target)):
        raise ValueError()
    if target.startswith('/'):
        segments = target[1:].split('/')
        if any(seg in ('', '.', '..') for seg in segments):
            raise ValueError()
        resolved = '/'.join(segments)
    else:
        if rels_name == '_rels/.rels':
            base = []
        else:
            rels_segments = rels_name.split('/')
            if len(rels_segments) < 3 or rels_segments[-2] != '_rels':
                raise ValueError()
            base = rels_segments[:-2]
        min_depth = 1 if base else 0
        resolved_segments = list(base)
        seen_normal = False
        for seg in target.split('/'):
            if seg in ('', '.'):
                raise ValueError()
            if seg == '..':
                if seen_normal or len(resolved_segments) <= min_depth:
                    raise ValueError()
                resolved_segments.pop()
            else:
                seen_normal = True
                resolved_segments.append(seg)
        resolved = '/'.join(resolved_segments)
    if resolved not in names:
        raise ValueError()
    return resolved

def check_zip_extra_no_nul(extra):
    pos = 0
    end = len(extra)
    while pos + 4 <= end:
        tp, ln = struct.unpack('<HH', extra[pos:pos + 4])
        pos += 4
        if pos + ln > end:
            raise ValueError()
        if tp == 0x7075:
            if ln < 5 or b'\x00' in extra[pos + 5:pos + ln] or b'\\' in extra[pos + 5:pos + ln]:
                raise ValueError()
        pos += ln

def inspect_raw_zip_entry_header(stream, part):
    if (part.orig_filename != part.filename or not safe_office_entry_name(part.orig_filename) or
        part.compress_type not in WORK_OFFICE_ALLOWED_COMPRESS_TYPES or
        part.flag_bits & 0x61 or part.header_offset < 0 or part.file_size < 0 or part.compress_size < 0):
        raise ValueError()
    check_zip_extra_no_nul(part.extra)
    stream.seek(part.header_offset)
    raw_header = stream.read(30)
    if len(raw_header) != 30:
        raise ValueError()
    sig, _ver, local_flags, local_method, _time, _date, _crc, _csize, _usize, fname_len, extra_len = struct.unpack(
        '<4sHHHHHLLLHH', raw_header
    )
    if sig != b'PK\x03\x04' or (local_flags & 0x61) or local_method != part.compress_type:
        raise ValueError()
    raw_fname = stream.read(fname_len)
    if len(raw_fname) != fname_len or b'\x00' in raw_fname or b'\\' in raw_fname:
        raise ValueError()
    decoded_fname = raw_fname.decode('utf-8' if (local_flags & 0x800) else 'cp437')
    if decoded_fname != part.orig_filename or decoded_fname != part.filename:
        raise ValueError()
    local_extra = stream.read(extra_len)
    if len(local_extra) != extra_len:
        raise ValueError()
    check_zip_extra_no_nul(local_extra)
    payload_offset = stream.tell()
    end_offset = getattr(part, '_end_offset', None)
    if end_offset is not None and payload_offset + part.compress_size > end_offset:
        raise ValueError()
    return payload_offset

def read_office_zip_part(stream, part, max_bytes, collect):
    payload_offset = inspect_raw_zip_entry_header(stream, part)
    if max_bytes < 0 or part.file_size > max_bytes:
        raise ValueError()
    stream.seek(payload_offset)
    actual = 0
    running_crc = 0
    chunks = [] if collect else None
    if part.compress_type == zipfile.ZIP_STORED:
        if part.compress_size != part.file_size:
            raise ValueError()
        remaining = part.compress_size
        while remaining > 0:
            chunk = stream.read(min(WORK_OFFICE_CHUNK_BYTES, remaining))
            if not chunk:
                raise ValueError()
            remaining -= len(chunk)
            actual += len(chunk)
            if actual > max_bytes or actual > part.file_size:
                raise ValueError()
            running_crc = zlib.crc32(chunk, running_crc)
            if collect:
                chunks.append(chunk)
    else:
        decompressor = zlib.decompressobj(-zlib.MAX_WBITS)
        remaining = part.compress_size
        while remaining > 0:
            comp_chunk = stream.read(min(WORK_OFFICE_CHUNK_BYTES, remaining))
            if not comp_chunk:
                raise ValueError()
            remaining -= len(comp_chunk)
            pending = comp_chunk
            while pending:
                out = decompressor.decompress(pending, WORK_OFFICE_CHUNK_BYTES)
                if out:
                    actual += len(out)
                    if actual > max_bytes or actual > part.file_size:
                        raise ValueError()
                    running_crc = zlib.crc32(out, running_crc)
                    if collect:
                        chunks.append(out)
                if decompressor.eof:
                    if decompressor.unused_data or remaining > 0:
                        raise ValueError()
                    pending = b''
                else:
                    pending = decompressor.unconsumed_tail
        while not decompressor.eof:
            out = decompressor.decompress(b'', WORK_OFFICE_CHUNK_BYTES)
            if not out:
                break
            actual += len(out)
            if actual > max_bytes or actual > part.file_size:
                raise ValueError()
            running_crc = zlib.crc32(out, running_crc)
            if collect:
                chunks.append(out)
        if not decompressor.eof or decompressor.unused_data:
            raise ValueError()
    if actual != part.file_size:
        raise ValueError()
    if (running_crc & 0xffffffff) != (part.CRC & 0xffffffff):
        raise ValueError()
    return (actual, b''.join(chunks)) if collect else (actual, None)

def validate_work_office(fd, root_dir, main_part, main_content_type, main_root_tag, media_exts, printer_settings_content_type):
    try:
        os.lseek(fd, 0, os.SEEK_SET)
        with os.fdopen(os.dup(fd), 'rb') as stream, zipfile.ZipFile(stream) as archive:
            parts = archive.infolist()
            if not parts or len(parts) > WORK_OFFICE_MAX_ZIP_ENTRIES:
                raise ValueError()
            names = set()
            declared_total = 0
            for part in parts:
                if (part.orig_filename != part.filename or not safe_office_entry_name(part.orig_filename) or
                    part.compress_type not in WORK_OFFICE_ALLOWED_COMPRESS_TYPES or
                    part.file_size < 0 or part.compress_size < 0):
                    raise ValueError()
                names.add(part.filename)
                declared_total += part.file_size
                if declared_total > WORK_OFFICE_MAX_TOTAL_UNCOMPRESSED_BYTES:
                    raise ValueError()
            if (len(names) != len(parts) or
                not {'[Content_Types].xml', '_rels/.rels', main_part} <= names):
                raise ValueError()
            total_read = 0
            default_bin_ctype = None
            printer_settings_overrides = set()
            printer_settings_parts = []
            for part in parts:
                name = part.filename
                kind = office_part_kind(name, root_dir, media_exts)
                if kind is None:
                    raise ValueError()
                remaining_budget = WORK_OFFICE_MAX_TOTAL_UNCOMPRESSED_BYTES - total_read
                if kind == 'printer_settings':
                    part_limit = min(remaining_budget, WORK_OFFICE_MAX_PRINTER_SETTINGS_BYTES)
                    actual, _ = read_office_zip_part(stream, part, part_limit, False)
                    total_read += actual
                    printer_settings_parts.append(name)
                    continue
                if kind == 'binary':
                    part_limit = min(remaining_budget, WORK_OFFICE_MAX_BINARY_PART_BYTES)
                    actual, _ = read_office_zip_part(stream, part, part_limit, False)
                    total_read += actual
                    continue
                part_limit = min(remaining_budget, WORK_OFFICE_MAX_XML_PART_BYTES)
                actual, data = read_office_zip_part(stream, part, part_limit, True)
                total_read += actual
                xml = data.decode('utf-8-sig')
                if '\0' in xml or OFFICE_XML_DTD_RE.search(xml):
                    raise ValueError()
                tree = ElementTree.fromstring(xml)
                if kind == 'content_types':
                    if tree.tag != TYPES + 'Types':
                        raise ValueError()
                    has_main = False
                    for node in tree:
                        if node.tag not in (TYPES + 'Default', TYPES + 'Override'):
                            raise ValueError()
                        ctype = (node.get('ContentType') or '').strip()
                        ctype_lower = ctype.lower()
                        if not ctype or any(bad in ctype_lower for bad in OFFICE_FORBIDDEN_CONTENT_TYPES):
                            raise ValueError()
                        if node.tag == TYPES + 'Default':
                            ext = (node.get('Extension') or '').strip().lower()
                            if ext == 'bin':
                                if ctype != printer_settings_content_type:
                                    raise ValueError()
                                default_bin_ctype = ctype
                        else:
                            part_name = (node.get('PartName') or '').strip()
                            if part_name.lower().endswith('.bin'):
                                if (not part_name.startswith('/') or
                                    office_part_kind(part_name[1:], root_dir, media_exts) != 'printer_settings' or
                                    ctype != printer_settings_content_type):
                                    raise ValueError()
                                printer_settings_overrides.add(part_name[1:])
                            if part_name == '/' + main_part and ctype == main_content_type:
                                has_main = True
                    if not has_main:
                        raise ValueError()
                elif kind == 'rels':
                    if tree.tag != RELS + 'Relationships':
                        raise ValueError()
                    office_targets = []
                    for node in tree:
                        if node.tag != RELS + 'Relationship' or node.get('TargetMode', 'Internal') != 'Internal':
                            raise ValueError()
                        rel_type = (node.get('Type') or '').strip()
                        if not rel_type or any(bad in rel_type.lower() for bad in OFFICE_FORBIDDEN_REL_TYPES):
                            raise ValueError()
                        resolved = resolve_office_rel_target(name, node.get('Target', ''), names)
                        if name == '_rels/.rels' and rel_type == OFFICE_DOCUMENT:
                            office_targets.append(resolved)
                    if name == '_rels/.rels' and office_targets != [main_part]:
                        raise ValueError()
                elif kind == 'svg':
                    for node in tree.iter():
                        local = node.tag.rsplit('}', 1)[-1].lower()
                        if local in ('script', 'foreignobject'):
                            raise ValueError()
                        if any(attr.rsplit('}', 1)[-1].lower().startswith('on') for attr in node.attrib):
                            raise ValueError()
                else:
                    if name == main_part and tree.tag != main_root_tag:
                        raise ValueError()
                    if any(node.tag.rsplit('}', 1)[-1].lower() in OFFICE_FORBIDDEN_ELEMENTS for node in tree.iter()):
                        raise ValueError()
            for ps_name in printer_settings_parts:
                if ps_name not in printer_settings_overrides and default_bin_ctype != printer_settings_content_type:
                    raise ValueError()
    except (ValueError, struct.error, ElementTree.ParseError, zipfile.BadZipFile, zlib.error, RuntimeError, NotImplementedError):
        raise Refused('unavailable')

def validate_work_pptx(fd):
    validate_work_office(
        fd, 'ppt', 'ppt/presentation.xml', PPTX_MAIN_PART, PPTX + 'presentation',
        PPTX_MEDIA_EXTS, PPTX_PRINTER_SETTINGS_TYPE
    )

def validate_work_xlsx(fd):
    validate_work_office(
        fd, 'xl', 'xl/workbook.xml', XLSX_MAIN_PART, XLSX + 'workbook',
        XLSX_MEDIA_EXTS, XLSX_PRINTER_SETTINGS_TYPE
    )

${nativeWorkDesign}

def write_work_intent(stage, intent, record):
    pending = intent + '-next'
    fd = os.open(pending, os.O_WRONLY|os.O_CREAT|os.O_TRUNC|os.O_NOFOLLOW, 0o600, dir_fd=stage)
    with os.fdopen(fd, 'w') as stream:
        json.dump(record, stream)
        stream.flush()
        os.fsync(stream.fileno())
    os.rename(pending, intent, src_dir_fd=stage, dst_dir_fd=stage)
    os.fsync(stage)

def work_placement(cfg, drive, reply):
    work = cfg['work']
    probe = cfg['mode'] == 'work-probe'
    stage_only = cfg['mode'] == 'work-stage'
    folder, parts = work_folder(work['folder']), work_parts(work['path'])
    if 'design' in work and 'format' in work:
        raise Refused('unavailable')
    if 'design' in work:
        format = work['design']
        if format not in ('html', 'svg'):
            raise Refused('unavailable')
    else:
        format = work.get('format', 'docx')
        if format not in ('docx', 'pptx', 'xlsx'):
            raise Refused('unavailable')
    if (not parts[-1].lower().endswith('.' + format) or len(parts) > 8 or
        not re.fullmatch(r'[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}', work['id'])):
        raise Refused('unavailable')
    is_design = format in ('html', 'svg')
    source_limit = (
        WORK_OFFICE_MAX_BYTES if format in ('pptx', 'xlsx')
        else (WORK_MAX_BYTES if format == 'docx' else DESIGN_MAX_BYTES)
    )

    def hold(stack, fd):
        stack.callback(os.close, fd)
        return fd

    def check_target(target):
        check()
        print(json.dumps({'checkTarget':True}), flush=True)
        if json.loads(sys.stdin.readline()).get('place') is not True: raise Changed()
        check()
        with ExitStack() as verify:
            root = hold(verify, bound_target(cfg))
            current = hold(verify, stage_directory(root, folder))
            if work_identity(current) != work_identity(target): raise Changed()

    with ExitStack() as stack:
        target = hold(stack, stage_directory(drive, folder))
        if work_identity(target) != work['folderIdentity']: raise Changed()
        parent = hold(stack, import_parent(cfg, not probe))
        if work_identity(parent)[0] != work_identity(target)[0]: raise Refused('staging_volume')
        stage_name = 'work-' + work['id']
        if not probe and not cfg.get('workRecovery'):
            try:
                os.mkdir(stage_name, 0o700, dir_fd=parent)
                os.fsync(parent)
            except FileExistsError: pass
        stage = hold(stack, os.open(stage_name, DIR, dir_fd=parent))
        stage_stat = os.fstat(stage)
        if stage_stat.st_uid != os.getuid() or stage_stat.st_mode & 0o077: raise Refused('unavailable')
        lock = hold(stack, os.open('lock', os.O_RDWR|os.O_CREAT|os.O_NOFOLLOW, 0o600, dir_fd=stage))
        fcntl.flock(lock, fcntl.LOCK_EX|fcntl.LOCK_NB)
        scope = {'root':{key:cfg['target'][key] for key in ('root', 'dev', 'ino')}, 'work':work}

        def place(name, prefix, prepare, remaining, limit):
            intent = prefix + 'intent'
            payload_name = prefix + 'payload'
            try: record_fd = os.open(intent, READ, dir_fd=stage)
            except FileNotFoundError: record = None
            else:
                with os.fdopen(record_fd, 'rb') as stream: record = json.loads(stream.read(16384))

            if record is not None:
                if record['scope'] != scope: raise Changed()
                placement = record['placement']
                suffix = record['suffix']
                try: payload = os.open(payload_name, READ, dir_fd=stage)
                except FileNotFoundError:
                    # Rename consumed the staged inode. Absence or replacement is ambiguous.
                    check_target(target)
                    try: placed = hold(stack, os.open(placement['name'], READ, dir_fd=target))
                    except FileNotFoundError: raise Changed()
                    if work_hash(placed, target, placement['name'], limit) != record['facts']: raise Changed()
                    os.fsync(target)
                    os.fsync(stage)
                    return placement
                if work_hash(hold(stack, payload), stage, payload_name, limit) != record['facts']: raise Changed()
                facts = record['facts']
                if probe: return
            else:
                if probe or (cfg.get('workRecovery') and not prefix): return
                if prepare: prepare()
                payload = hold(stack, os.open(payload_name, READ, dir_fd=stage))
                facts = work_hash(payload, stage, payload_name, limit)
                suffix = 1

            stem, extension = os.path.splitext(name)
            for index in range(suffix, 1001):
                candidate = name if index == 1 else stem + ' (' + str(index) + ')' + extension
                placement = dict(facts, name=candidate)
                write_work_intent(stage, intent, {'scope':scope, 'facts':facts, 'placement':placement, 'suffix':index})
                check_target(target)
                if facts['size'] > remaining: raise OSError(errno.EDQUOT, 'no room')
                try: exclusive_rename(stage, payload_name, target, candidate)
                except OSError as error:
                    if error.errno not in (errno.EEXIST, errno.ENOTEMPTY): raise
                    continue
                os.fsync(target)
                os.fsync(stage)
                reply['added'] += 1
                return placement
            raise Refused('unavailable')

        def prepare_source():
            check_target(target)
            output = hold(stack, directory(work['outputRoot']))
            if work_identity(output) != work['outputIdentity']: raise Changed()
            source_parent = hold(stack, stage_directory(output, parts[:-1]))
            source = hold(stack, os.open(parts[-1], READ, dir_fd=source_parent))
            info = os.fstat(source)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or not 0 < info.st_size <= source_limit:
                raise Refused('unavailable')
            # With no committed intent, a payload can only be an interrupted copy.
            try: os.unlink('payload', dir_fd=stage)
            except FileNotFoundError: pass
            copy_file(source, stage, 'payload', identity(info))
            payload = hold(stack, os.open('payload', READ, dir_fd=stage))
            if format == 'docx': validate_work_docx(payload)
            elif format == 'pptx': validate_work_pptx(payload)
            elif format == 'xlsx': validate_work_xlsx(payload)
            else: prepare_work_preview(stage, payload, format)

        remaining = cfg.get('remaining')
        if remaining is None:
            remaining = max(WORK_MAX_BYTES * 2, source_limit * 2)
        if stage_only:
            if is_design: raise Refused('unavailable')
            prepare_source()
            payload = hold(stack, os.open('payload', READ, dir_fd=stage))
            facts = work_hash(payload, stage, 'payload', source_limit)
            if facts['size'] > remaining: raise OSError(errno.EDQUOT, 'no room')
            os.fsync(stage)
            reply.update(state='completed', placement=dict(facts, name=parts[-1]))
            return
        placed = place(parts[-1], '', prepare_source, remaining, source_limit)
        if placed is None: return
        if is_design:
            if reply['added']: remaining -= placed['size']
            # Tie the preview name to the actual editable sibling selected on collision.
            preview = place(placed['name'] + '.png', 'preview-', None, remaining, WORK_MAX_BYTES)
            if preview is None: return
            reply['previewPlacement'] = preview
        reply.update(state='completed', placement=placed)
`
