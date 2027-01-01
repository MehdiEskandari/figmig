fn main() {
    // `sqlx::migrate!` embeds the migration directory in the CLI binary.
    // Keep Cargo's dependency graph aware of every added, removed, or edited
    // migration so `start_all.sh` cannot stage a stale migrator executable.
    println!("cargo:rerun-if-changed=../../migrations");
}
