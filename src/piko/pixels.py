"""Pictures of one window, using only what Windows and Python already provide."""
from __future__ import annotations

import base64
import ctypes
import struct
import zlib
from ctypes import wintypes


def png_base64(rgb: bytes, size: tuple[int, int]) -> str:
    width, height = size
    if len(rgb) != width * height * 3:
        raise ValueError("The picture does not have the size it says")
    # Each row starts with a zero: "stored as it is".
    rows = b"".join(b"\0" + rgb[start:start + width * 3]
                    for start in range(0, len(rgb), width * 3))

    def part(kind: bytes, data: bytes) -> bytes:
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data)))
    return base64.b64encode(
        b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + part(b"IDAT", zlib.compress(rows, 6)) + part(b"IEND", b"")).decode("ascii")


def rgb_from_bgra(raw: bytes) -> bytes:
    rgb = bytearray(len(raw) // 4 * 3)
    rgb[0::3], rgb[1::3], rgb[2::3] = raw[2::4], raw[1::4], raw[0::4]
    return bytes(rgb)


def is_blank(rgb: bytes) -> bool:
    """Protected or GPU-only windows come back in one flat colour: not a picture."""
    return all(max(channel, default=0) - min(channel, default=0) < 3
               for channel in (rgb[0::3], rgb[1::3], rgb[2::3]))


class _BitmapInfo(ctypes.Structure):
    _fields_ = [("biSize", wintypes.DWORD), ("biWidth", wintypes.LONG),
                ("biHeight", wintypes.LONG), ("biPlanes", wintypes.WORD),
                ("biBitCount", wintypes.WORD), ("biCompression", wintypes.DWORD),
                ("biSizeImage", wintypes.DWORD), ("biXPelsPerMeter", wintypes.LONG),
                ("biYPelsPerMeter", wintypes.LONG), ("biClrUsed", wintypes.DWORD),
                ("biClrImportant", wintypes.DWORD), ("bmiColors", wintypes.DWORD * 3)]


def window_rgb(hwnd: int, width: int, height: int) -> bytes | None:
    """Ask this one window to paint itself. Whatever covers it is never included."""
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
    user32.GetDC.argtypes, user32.GetDC.restype = [wintypes.HWND], wintypes.HDC
    user32.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
    user32.PrintWindow.argtypes = [wintypes.HWND, wintypes.HDC, wintypes.UINT]
    gdi32.CreateCompatibleDC.argtypes, gdi32.CreateCompatibleDC.restype = [wintypes.HDC], wintypes.HDC
    gdi32.CreateDIBSection.argtypes = [wintypes.HDC, ctypes.POINTER(_BitmapInfo), wintypes.UINT,
                                       ctypes.POINTER(ctypes.c_void_p), wintypes.HANDLE, wintypes.DWORD]
    gdi32.CreateDIBSection.restype = wintypes.HBITMAP
    gdi32.SelectObject.argtypes = [wintypes.HDC, wintypes.HGDIOBJ]
    gdi32.SelectObject.restype = wintypes.HGDIOBJ
    gdi32.DeleteObject.argtypes, gdi32.DeleteDC.argtypes = [wintypes.HGDIOBJ], [wintypes.HDC]

    screen = user32.GetDC(None)
    memory = gdi32.CreateCompatibleDC(screen)
    info = _BitmapInfo(biSize=40, biWidth=width, biHeight=-height, biPlanes=1, biBitCount=32)
    bits = ctypes.c_void_p()
    bitmap = gdi32.CreateDIBSection(memory, ctypes.byref(info), 0, ctypes.byref(bits), None, 0)
    try:
        if not bitmap or not bits:
            return None
        previous = gdi32.SelectObject(memory, bitmap)
        # 2 = PW_RENDERFULLCONTENT, which also covers browsers and modern apps.
        painted = user32.PrintWindow(hwnd, memory, 2)
        gdi32.GdiFlush()
        raw = ctypes.string_at(bits, width * height * 4) if painted else None
        gdi32.SelectObject(memory, previous)
        return rgb_from_bgra(raw) if raw else None
    finally:
        if bitmap:
            gdi32.DeleteObject(bitmap)
        gdi32.DeleteDC(memory)
        user32.ReleaseDC(None, screen)
