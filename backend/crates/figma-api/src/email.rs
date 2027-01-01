//! Compatibility re-export for API call sites.
//!
//! Provider ownership lives in `figma-email` so API transactional messages and
//! realtime-owned notification digests use the same SMTP/SendGrid behavior.

pub use figma_email::{
    configured_provider_supports_external_delivery, document_invite, password_reset, send,
    DeliveryReceipt, DocumentInviteTemplate, Email, RenderedEmail,
};
