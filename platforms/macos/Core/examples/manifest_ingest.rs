use std::env;
use std::fs;
use std::process::ExitCode;
use std::time::Instant;

use figmig_mac_core::{
    figmig_core_create_from_manifest_json, figmig_core_destroy, figmig_core_get_page_info,
    figmig_core_get_stats, figmig_core_set_active_page, FigmigCoreStats, FigmigPageInfo,
};

fn main() -> ExitCode {
    let Some(path) = env::args().nth(1) else {
        eprintln!("usage: cargo run --release --example manifest_ingest -- <manifest.json>");
        return ExitCode::from(2);
    };
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) => {
            eprintln!("failed to read {path}: {error}");
            return ExitCode::FAILURE;
        }
    };
    let mut error = [0_u8; 2_048];
    let started = Instant::now();
    let core = unsafe {
        figmig_core_create_from_manifest_json(
            bytes.as_ptr(),
            bytes.len(),
            error.as_mut_ptr(),
            error.len(),
        )
    };
    let elapsed = started.elapsed();
    if core.is_null() {
        let end = error
            .iter()
            .position(|byte| *byte == 0)
            .unwrap_or(error.len());
        eprintln!(
            "manifest rejected: {}",
            String::from_utf8_lossy(&error[..end])
        );
        return ExitCode::FAILURE;
    }

    let mut stats = FigmigCoreStats::default();
    let mut page = FigmigPageInfo::default();
    unsafe {
        assert!(figmig_core_get_stats(core, &mut stats));
    }
    let mut largest_page_index = 0;
    let mut largest_page_nodes = 0;
    for page_index in 0..stats.page_count {
        let mut candidate = FigmigPageInfo::default();
        unsafe { assert!(figmig_core_get_page_info(core, page_index, &mut candidate)) };
        if candidate.node_count > largest_page_nodes {
            largest_page_index = page_index;
            largest_page_nodes = candidate.node_count;
        }
    }
    let activation_started = Instant::now();
    unsafe { assert!(figmig_core_set_active_page(core, largest_page_index)) };
    let activation_elapsed = activation_started.elapsed();
    unsafe {
        assert!(figmig_core_get_stats(core, &mut stats));
        assert!(figmig_core_get_page_info(
            core,
            largest_page_index,
            &mut page
        ));
    }
    let page_name = unsafe {
        std::str::from_utf8_unchecked(std::slice::from_raw_parts(
            page.name_bytes,
            page.name_length,
        ))
    };
    println!(
        "{{\"manifestBytes\":{},\"loadMilliseconds\":{:.3},\"largestPageActivationMilliseconds\":{:.3},\"logicalNodes\":{},\"renderItems\":{},\"textLayoutItems\":{},\"pages\":{},\"activePageName\":{:?},\"activePageNodes\":{},\"unsupportedVisibleNodes\":{},\"documentGraphBytes\":{},\"renderItemBytes\":{},\"textLayoutItemBytes\":{},\"spatialIndexBytes\":{}}}",
        bytes.len(),
        elapsed.as_secs_f64() * 1_000.0,
        activation_elapsed.as_secs_f64() * 1_000.0,
        stats.logical_node_count,
        stats.render_item_count,
        stats.text_layout_item_count,
        stats.page_count,
        page_name,
        page.node_count,
        stats.unsupported_visible_node_count,
        stats.document_graph_bytes,
        stats.render_item_bytes,
        stats.text_layout_item_bytes,
        stats.spatial_index_bytes,
    );
    unsafe { figmig_core_destroy(core) };
    ExitCode::SUCCESS
}
