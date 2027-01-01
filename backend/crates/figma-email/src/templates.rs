//! Figmig transactional email. Table markup and inline styles keep the
//! messages readable in clients that strip stylesheets or block external images.

/// A fully rendered multipart email payload.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RenderedEmail {
    pub subject: String,
    pub body_text: String,
    pub body_html: String,
}

/// Dynamic fields for the document invitation card.
#[derive(Clone, Copy, Debug)]
pub struct DocumentInviteTemplate<'a> {
    pub inviter_name: &'a str,
    pub document_name: &'a str,
    pub document_url: &'a str,
    pub inviter_avatar_url: Option<&'a str>,
    pub thumbnail_url: Option<&'a str>,
    /// Complete visible label, for example `Last edited 24 minutes ago`.
    pub last_edited_label: &'a str,
    /// Destination used when the recipient clicks the Figmig wordmark.
    pub home_url: &'a str,
}

const EMAIL_CSS: &str = r#"
body{margin:0;padding:0;background:#fff;color:#000;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table,td{border-spacing:0;border:0;mso-table-lspace:0;mso-table-rspace:0}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic}
a{outline:none;color:#000;text-decoration:none}
a:hover{text-decoration:none!important}
p,h1{margin:0}
.active-t:hover{opacity:.8}
.gmail-fix{background:#fff;min-width:320px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19.5px;color:#222}
.text-secondary{color:#848484!important}
@media only screen and (max-width:375px) and (min-width:320px){.gmail-fix{min-width:320px!important}}
@media only screen and (max-width:414px) and (min-width:413px){.gmail-fix{min-width:413px!important}}
@media screen and (max-width:800px){
  .w-100p{width:100%!important}
  .wi-100p img{width:100%!important;height:auto!important}
  .pb-60{padding-bottom:50px!important}
}
"#;

/// Keep the advertised lifetime consistent with password_reset_tokens in the API.
pub fn password_reset(reset_url: &str, home_url: &str) -> RenderedEmail {
    let wordmark = wordmark(home_url);
    let body_text = format!(
        "Reset your Figmig password\n\n\
Use this link to choose a new password. It expires after three days.\n\n\
Reset your password: {reset_url}\n\n\
If you didn’t request a reset, you can ignore this email. Your password will stay the same.\n"
    );
    let reset_url = escape_html(reset_url);
    let footer = footer(true, "32px 24px");
    let body_html = format!(
        r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reset your Figmig password</title><style>{EMAIL_CSS}</style></head>
<body>
<table role="presentation" class="gmail-fix" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;min-width:320px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19.5px;color:#222">
<tr><td align="center">
<table role="presentation" class="w-100p" width="650" cellpadding="0" cellspacing="0" style="max-width:650px;margin:0 auto">
<tr><td align="left" style="padding:28px 24px 24px">{wordmark}</td></tr>
<tr><td class="pb-60" style="padding:0 10px 60px">
<table role="presentation" class="w-100p" width="550" cellpadding="0" cellspacing="0" style="max-width:550px;margin:0 auto">
<tr><td align="center" style="font-size:24px;line-height:32px;font-weight:normal;font-family:Arial,Helvetica,sans-serif;color:#000;padding:30px 20px 30px;text-align:center"><h1 style="font-size:24px;line-height:32px;font-weight:normal;font-family:Arial,Helvetica,sans-serif;color:#000;margin:0;padding-bottom:0"><strong>Reset your Figmig password</strong></h1></td></tr>
<tr><td align="center" style="font-size:18px;line-height:24px;font-weight:normal;font-family:Arial,Helvetica,sans-serif;color:#000;padding:0 20px 30px;text-align:center"><p style="font-size:18px;line-height:24px;font-weight:normal;font-family:Arial,Helvetica,sans-serif;color:#000;margin:0;padding-bottom:0;text-align:center">Use this link to choose a new password. It expires after three days.</p></td></tr>
<tr><td align="center" class="pb-60" style="padding:20px 0 60px">
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto"><tr><td align="center" class="active-t" style="background-color:#fff;font-weight:bold;font-size:18px;line-height:22px;font-family:Helvetica,Arial,sans-serif;border:3px solid #000;border-radius:5px"><a class="link" href="{reset_url}" target="_blank" style="padding:12px 27px;color:#000;text-decoration:none;display:block">Reset your password</a></td></tr></table>
</td></tr>
<tr><td align="center" style="font-size:14px;line-height:18px;font-weight:normal;font-family:Arial,Helvetica,sans-serif;color:#000;padding:0 20px 0;text-align:center"><p style="font-size:14px;line-height:24px;font-weight:normal;font-family:Arial,Helvetica,sans-serif;color:#000;margin:0;padding-bottom:0;text-align:center">If you didn’t request a reset, you can ignore this email. Your password will stay the same.</p></td></tr>
</table>
</td></tr>
{footer}
</table>
</td></tr></table>
</body></html>"#
    );
    RenderedEmail {
        subject: "Reset your Figmig password".to_string(),
        body_text,
        body_html,
    }
}

/// Render the Figmig file-invitation card used when a collaborator receives a
/// new direct document grant. Existing ACL role changes must not call this.
pub fn document_invite(input: DocumentInviteTemplate<'_>) -> RenderedEmail {
    let inviter_name = escape_html(input.inviter_name);
    let document_name = escape_html(input.document_name);
    let document_url = escape_html(input.document_url);
    let wordmark = wordmark(input.home_url);
    let last_edited_label = escape_html(input.last_edited_label);
    let subject = format!(
        "{} has invited you to {}",
        sanitize_header(input.inviter_name),
        sanitize_header(input.document_name)
    );
    let subject_html = escape_html(&subject);
    let body_text = format!(
        "{} has invited you to \"{}\"\n\n{}\nInvited by {}\n{}\n\nAccept: {}\n",
        clean_text(input.inviter_name),
        clean_text(input.document_name),
        clean_text(input.document_name),
        clean_text(input.inviter_name),
        clean_text(input.last_edited_label),
        clean_text(input.document_url),
    );
    let avatar = avatar_markup(input.inviter_avatar_url, input.inviter_name);
    let thumbnail = thumbnail_markup(input.thumbnail_url, &document_url);
    let footer = footer(false, "24px 32px");
    let body_html = format!(
        r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{subject_html}</title><style>{EMAIL_CSS}</style></head>
<body>
<table role="presentation" class="gmail-fix" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;min-width:320px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19.5px;color:#222">
<tr><td align="center">
<table role="presentation" class="w-100p" width="540" cellpadding="0" cellspacing="0" style="max-width:650px;margin:0 auto">
<tr><td align="left" style="padding-top:28px;padding-bottom:24px">{wordmark}</td></tr>
<tr><td align="center" style="font-size:24px;line-height:32px;font-weight:700;font-family:Arial,Helvetica,sans-serif;color:#000;padding:8px 0 32px;width:540px;text-align:left"><p style="font-size:24px;line-height:32px;font-weight:400;margin:0;text-align:left"><strong style="font-weight:700">{inviter_name}</strong> has invited you to “<strong style="font-weight:700">{document_name}</strong>”</p></td></tr>
<tr><td>
<table role="presentation" class="w-100p" width="540" cellpadding="0" cellspacing="0" style="max-width:540px;margin:0 auto;border:2px solid #e6e6e6;border-radius:8px;background:#fff;padding:40px">
<tr><td colspan="2"><a href="{document_url}" target="_blank" style="font-size:24px;line-height:140%;font-family:Arial,Helvetica,sans-serif;color:#000;font-weight:900;margin:0;padding-bottom:0;text-decoration:none">{document_name}</a></td></tr>
<tr style="height:8px"></tr>
<tr>
<td style="width:42px">{avatar}</td>
<td><table role="presentation" style="font-size:14px;line-height:21px;font-family:Arial,Helvetica,sans-serif"><tr><td><p class="text-secondary" style="font-size:14px;line-height:21px;color:#848484;margin:0">Invited by <strong style="font-weight:700">{inviter_name}</strong></p></td></tr><tr><td><p class="text-secondary" style="font-size:14px;line-height:21px;color:#848484;margin:0">{last_edited_label}</p></td></tr></table></td>
</tr>
<tr style="height:32px"></tr>
<tr><td colspan="2" align="center" class="wi-100p" style="width:460px;max-width:460px">{thumbnail}</td></tr>
<tr style="height:32px"></tr>
<tr><td colspan="2" align="center" class="active-t" style="background-color:#fff;font-weight:bold;font-size:18px;line-height:22px;font-family:Helvetica,Arial,sans-serif;border:3px solid #000;border-radius:5px"><a class="link" href="{document_url}" target="_blank" style="padding:12px 27px;color:#000;text-decoration:none;display:block">Accept</a></td></tr>
</table>
</td></tr>
<tr><td height="36" style="height:36px;line-height:36px;font-size:1px">&nbsp;</td></tr>
{footer}
</table>
</td></tr></table>
</body></html>"#
    );
    RenderedEmail {
        subject,
        body_text,
        body_html,
    }
}

fn avatar_markup(url: Option<&str>, inviter_name: &str) -> String {
    match url.map(str::trim).filter(|value| !value.is_empty()) {
        Some(url) => format!(
            r#"<img src="{}" alt="" style="height:32px;width:32px;border-radius:50%">"#,
            escape_html(url)
        ),
        None => {
            let initial = inviter_name
                .trim()
                .chars()
                .next()
                .unwrap_or('F')
                .to_uppercase()
                .collect::<String>();
            format!(
                r#"<table role="presentation" width="32" height="32" cellpadding="0" cellspacing="0" style="width:32px;height:32px;border-radius:50%;background:#e6e6e6"><tr><td align="center" valign="middle" style="font-size:13px;line-height:32px;font-family:Arial,Helvetica,sans-serif;color:#555;text-align:center">{}</td></tr></table>"#,
                escape_html(&initial)
            )
        }
    }
}

fn thumbnail_markup(url: Option<&str>, document_url: &str) -> String {
    match url.map(str::trim).filter(|value| !value.is_empty()) {
        Some(url) => format!(
            r#"<a href="{document_url}" target="_blank" style="text-decoration:none"><img src="{}" width="460" alt="View the file" style="width:460px;max-width:460px;height:280px;max-height:280px;object-fit:cover;font-size:14px;font-family:Arial,Helvetica,sans-serif;color:#000;vertical-align:top;line-height:18px;background-color:#f2f2f2;text-align:center;border-radius:4px"></a>"#,
            escape_html(url)
        ),
        None => format!(
            r#"<a href="{document_url}" target="_blank" aria-label="View the file" style="display:block;width:460px;max-width:460px;height:280px;background:#f2f2f2;border-radius:4px;text-decoration:none"><span style="display:block;height:280px;line-height:280px;font-size:1px;color:#f2f2f2">&nbsp;</span></a>"#
        ),
    }
}

fn wordmark(home_url: &str) -> String {
    format!(
        r#"<a href="{}" target="_blank" style="color:#111;font-family:Arial,Helvetica,sans-serif;font-weight:700;font-size:24px;line-height:32px;letter-spacing:-1px;text-decoration:none">Figmig</a>"#,
        escape_html(home_url)
    )
}

fn footer(border_top: bool, copy_padding: &str) -> String {
    let border = if border_top {
        "border-top:1px solid #dedede;"
    } else {
        ""
    };
    format!(
        r#"<tr><td align="center" style="{border}padding:{copy_padding};color:#666;font-size:13px;line-height:20px">Sent by Figmig</td></tr>"#
    )
}

fn clean_text(value: &str) -> String {
    value
        .replace(['\r', '\n'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn sanitize_header(value: &str) -> String {
    clean_text(value).chars().take(240).collect()
}

fn escape_html(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for character in value.chars() {
        match character {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '"' => escaped.push_str("&quot;"),
            '\'' => escaped.push_str("&#39;"),
            _ => escaped.push(character),
        }
    }
    escaped
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reset_template_escapes_only_the_html_url() {
        let email = password_reset(
            "https://example.com/reset?token=a&return=\"files\"",
            "https://example.com/",
        );
        assert_eq!(email.subject, "Reset your Figmig password");
        assert!(email.body_html.contains("width=\"650\""));
        assert!(email.body_html.contains("width=\"550\""));
        assert!(email.body_html.contains("padding:30px 20px 30px"));
        assert!(email.body_html.contains("border:3px solid #000"));
        assert!(email
            .body_html
            .contains("padding:12px 27px;color:#000;text-decoration:none;display:block"));
        assert!(email.body_html.contains("border-top:1px solid #dedede"));
        assert!(email.body_html.contains("expires after three days"));
        assert!(email
            .body_html
            .contains("token=a&amp;return=&quot;files&quot;"));
        assert!(!email.body_html.contains("token=a&return=\"files\""));
        assert!(email.body_text.contains("after three days"));
        assert!(email.body_text.contains(r#"token=a&return="files""#));
        assert!(email.body_html.contains(">Figmig</a>"));
        assert!(!email.body_html.contains("<img"));
        assert!(!email.body_html.contains("figma.com"));
    }

    #[test]
    fn invite_template_escapes_dynamic_copy() {
        let email = document_invite(DocumentInviteTemplate {
            inviter_name: "Alice <Admin>",
            document_name: "Design & Prototype",
            document_url: "https://example.com/design/?doc=1&mode=edit",
            inviter_avatar_url: Some("https://example.com/avatar?a=1&b=2"),
            thumbnail_url: Some("https://example.com/thumb?a=1&b=2"),
            last_edited_label: "Last edited 24 minutes ago",
            home_url: "https://example.com/",
        });
        assert_eq!(
            email.subject,
            "Alice <Admin> has invited you to Design & Prototype"
        );
        assert!(email.body_html.contains("width=\"540\""));
        assert!(email.body_html.contains("border:2px solid #e6e6e6"));
        assert!(email.body_html.contains("padding:40px"));
        assert!(email
            .body_html
            .contains("width=\"460\" alt=\"View the file\""));
        assert!(email.body_html.contains("height:280px;max-height:280px"));
        assert!(!email.body_html.contains("width=\"460\" height=\"280\""));
        assert!(email.body_html.contains("font-size:24px;line-height:140%"));
        assert!(email.body_html.contains("Alice &lt;Admin&gt;"));
        assert!(email.body_html.contains("Design &amp; Prototype"));
        assert!(email.body_html.contains("doc=1&amp;mode=edit"));
        assert!(!email.body_html.contains("Alice <Admin>"));
        assert!(email.body_text.contains("Alice <Admin>"));
    }

    #[test]
    fn invite_template_has_stable_fallback_paint_without_remote_media() {
        let email = document_invite(DocumentInviteTemplate {
            inviter_name: "Morgan",
            document_name: "Variables",
            document_url: "https://example.com/design/?doc=1",
            inviter_avatar_url: None,
            thumbnail_url: None,
            last_edited_label: "Last edited just now",
            home_url: "https://example.com/",
        });
        assert!(email.body_html.contains("background:#e6e6e6"));
        assert!(email.body_html.contains("height:280px;background:#f2f2f2"));
        assert!(email.body_html.contains(">M</td>"));
        assert!(email.body_html.contains(">Figmig</a>"));
        assert!(!email.body_html.contains("<img"));
        assert!(!email.body_html.contains("figma.com"));
    }
}
