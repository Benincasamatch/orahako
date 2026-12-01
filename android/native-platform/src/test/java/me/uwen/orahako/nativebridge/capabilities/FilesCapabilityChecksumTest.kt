package me.uwen.orahako.nativebridge.capabilities

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FilesCapabilityChecksumTest {
    @Test
    fun `sha256Hex produces the known digest`() {
        assertEquals(
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            sha256Hex("abc".toByteArray(Charsets.UTF_8)),
        )
    }

    @Test
    fun `sha256Hex pads every byte to two lowercase digits`() {
        assertEquals("000f10ff", byteArrayOf(0x00, 0x0f, 0x10, 0xff.toByte()).toHexDigits())
    }

    @Test
    fun `isSha256Hex only accepts 64 lowercase hex characters`() {
        assertTrue(isSha256Hex("a".repeat(64)))
        assertFalse(isSha256Hex("A".repeat(64)))
        assertFalse(isSha256Hex("a".repeat(63)))
        assertFalse(isSha256Hex("g".repeat(64)))
    }
}
