use std::path::PathBuf;

use figma_email::{document_invite, password_reset, DocumentInviteTemplate};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let output_dir = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("target/email-template-previews"));
    std::fs::create_dir_all(&output_dir)?;

    let reset = password_reset(
        "https://example.com/login/#/reset/preview-token",
        "https://example.com/",
    );
    std::fs::write(output_dir.join("password-reset.html"), reset.body_html)?;

    let invite = document_invite(DocumentInviteTemplate {
        inviter_name: "Morgan Lee",
        document_name: "Design system",
        document_url: "https://example.com/design/?doc=preview",
        inviter_avatar_url: None,
        thumbnail_url: None,
        last_edited_label: "Last edited 24 minutes ago",
        home_url: "https://example.com/",
    });
    std::fs::write(output_dir.join("document-invite.html"), invite.body_html)?;

    println!("{}", output_dir.display());
    Ok(())
}
