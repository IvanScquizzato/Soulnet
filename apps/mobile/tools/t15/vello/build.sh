#!/bin/bash
# Compila el filtro de Vello para el celular (aarch64) con el NDK. Rust: rustup, con el destino aarch64-linux-android
cd "$(dirname "$0")" || exit 1
B=C:/Android/sdk/ndk/27.1.12297006/toolchains/llvm/prebuilt/windows-x86_64/bin
export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$B/aarch64-linux-android30-clang.cmd"
export CC_aarch64_linux_android="$B/aarch64-linux-android30-clang.cmd" AR_aarch64_linux_android="$B/llvm-ar.exe"
# (los programas que corren en la PC al compilar: con el enlazador que trae Rust, no con los gcc de la máquina)
SC=$(ls -d ~/.rustup/toolchains/stable-x86_64-pc-windows-gnu/lib/rustlib/x86_64-pc-windows-gnu/bin/self-contained)
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER="$(cygpath -m "$SC")/x86_64-w64-mingw32-gcc.exe" CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS="-Clink-self-contained=yes"
export PATH="$SC:$PATH"
~/.cargo/bin/cargo build --release --target aarch64-linux-android "$@"
