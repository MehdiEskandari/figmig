use std::env;
use std::fs;
use std::hint::black_box;
use std::process::ExitCode;
use std::time::Instant;

use serde_json::Value;

fn main() -> ExitCode {
    let Some(path) = env::args().nth(1) else {
        eprintln!(
            "usage: cargo run --release --example manifest_value_baseline -- <manifest.json>"
        );
        return ExitCode::from(2);
    };
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) => {
            eprintln!("failed to read {path}: {error}");
            return ExitCode::FAILURE;
        }
    };
    let started = Instant::now();
    let value: Value = match serde_json::from_slice(&bytes) {
        Ok(value) => value,
        Err(error) => {
            eprintln!("manifest rejected: {error}");
            return ExitCode::FAILURE;
        }
    };
    let elapsed = started.elapsed();
    let logical_nodes = value
        .get("nodes")
        .and_then(Value::as_array)
        .map_or(0, Vec::len);
    black_box(&value);
    println!(
        "{{\"manifestBytes\":{},\"valueParseMilliseconds\":{:.3},\"logicalNodes\":{}}}",
        bytes.len(),
        elapsed.as_secs_f64() * 1_000.0,
        logical_nodes,
    );
    ExitCode::SUCCESS
}
