/** Exact static glyph geometry transferred from the native Layout renderer. */
export function InspectorLayoutIcon({ name }: { name: string }) {
  switch (name) {
    case "variableLibrary":
      return (
        <svg
          className="design-variable-set-menu-library-icon"
          width="16"
          height="16"
          fill="none"
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M12.01 5.694a.75.75 0 0 1 .991.71v4.287c0 .379-.215.724-.553.894l-4.723 2.362a.5.5 0 0 1-.448 0l-4.723-2.362a1 1 0 0 1-.555-.894V6.404c0-.522.518-.873.993-.71l.094.04L7.5 7.94l4.414-2.207zM3 10.691l4 2V8.808l-4-2zm5-1.882v3.881l4-1.999V6.81zM7.501 2a2 2 0 1 1-.002 4.002A2 2 0 0 1 7.501 2m0 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2"
          />
        </svg>
      );
    case "checkMenu":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M15.584 7.722a.5.5 0 0 1 .832.555l-5 7.5a.502.502 0 0 1-.77.076l-3-3a.5.5 0 0 1 .708-.707l2.568 2.569z"
          />
        </svg>
      );
    case "layoutNone":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M11.653 13.008A1.5 1.5 0 0 1 13 14.5v2l-.008.153a1.5 1.5 0 0 1-1.339 1.34L11.5 18h-2l-.153-.008a1.5 1.5 0 0 1-1.34-1.339L8 16.5v-2a1.5 1.5 0 0 1 1.347-1.492L9.5 13h2zM9.5 14a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5zm7.153-5.992A1.5 1.5 0 0 1 18 9.5v2l-.008.153a1.5 1.5 0 0 1-1.339 1.34L16.5 13h-2l-.153-.008a1.5 1.5 0 0 1-1.34-1.339L13 11.5v-2a1.5 1.5 0 0 1 1.347-1.492L14.5 8h2zM14.5 9a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5zM9.653 6.008A1.5 1.5 0 0 1 11 7.5v2l-.008.153a1.5 1.5 0 0 1-1.339 1.34L9.5 11h-2l-.153-.008a1.5 1.5 0 0 1-1.34-1.339L6 9.5v-2a1.5 1.5 0 0 1 1.347-1.492L7.5 6h2zM7.5 7a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5z"
          ></path>
        </svg>
      );
    case "layoutVerticalSmall":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M9.654 13.008A1.5 1.5 0 0 1 11 14.5v2l-.008.153a1.5 1.5 0 0 1-1.338 1.34L9.5 18h-2l-.153-.008a1.5 1.5 0 0 1-1.339-1.339L6 16.5v-2a1.5 1.5 0 0 1 1.347-1.492L7.5 13h2zM15.5 6a.5.5 0 0 1 .49.4l.01.1v9.794l1.146-1.146a.501.501 0 0 1 .708.707l-2 2a.5.5 0 0 1-.707 0l-2-2a.5.5 0 0 1 .707-.707L15 16.294V6.5l.01-.1a.5.5 0 0 1 .49-.4m-8 8a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5zm2.154-7.992A1.5 1.5 0 0 1 11 7.5v2l-.008.153a1.5 1.5 0 0 1-1.338 1.34L9.5 11h-2l-.153-.008a1.5 1.5 0 0 1-1.339-1.339L6 9.5v-2a1.5 1.5 0 0 1 1.347-1.492L7.5 6h2zM7.5 7a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5z"
          ></path>
        </svg>
      );
    case "layoutHorizontalSmall":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M15.147 13.147a.5.5 0 0 1 .707 0l2 2a.5.5 0 0 1 0 .707l-2 2a.5.5 0 0 1-.707-.707L16.293 16H6.5l-.101-.01a.5.5 0 0 1 0-.98L6.5 15h9.793l-1.146-1.146a.5.5 0 0 1 0-.707m-5.493-7.14A1.5 1.5 0 0 1 11 7.5v2l-.007.153a1.5 1.5 0 0 1-1.34 1.34L9.5 11h-2l-.153-.008a1.5 1.5 0 0 1-1.339-1.339L6 9.5v-2a1.5 1.5 0 0 1 1.347-1.492L7.5 6h2zm7 0A1.5 1.5 0 0 1 18 7.5v2l-.007.153a1.5 1.5 0 0 1-1.34 1.34L16.5 11h-2l-.153-.008a1.5 1.5 0 0 1-1.339-1.339L13 9.5v-2a1.5 1.5 0 0 1 1.347-1.492L14.5 6h2zM14.5 7a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5zm-7 0a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5z"
          ></path>
        </svg>
      );
    case "layoutGrid":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M9.653 13.008A1.5 1.5 0 0 1 11 14.5v2l-.008.153a1.5 1.5 0 0 1-1.339 1.34L9.5 18h-2a1.5 1.5 0 0 1-1.492-1.347L6 16.5v-2A1.5 1.5 0 0 1 7.5 13h2zm7 0A1.5 1.5 0 0 1 18 14.5v2l-.008.153a1.5 1.5 0 0 1-1.339 1.34L16.5 18h-2a1.5 1.5 0 0 1-1.492-1.347L13 16.5v-2a1.5 1.5 0 0 1 1.5-1.5h2zM7.5 14a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5zm7 0a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5zM9.653 6.008A1.5 1.5 0 0 1 11 7.5v2l-.008.153a1.5 1.5 0 0 1-1.339 1.34L9.5 11h-2a1.5 1.5 0 0 1-1.492-1.347L6 9.5v-2A1.5 1.5 0 0 1 7.5 6h2zm7 0A1.5 1.5 0 0 1 18 7.5v2l-.008.153a1.5 1.5 0 0 1-1.339 1.34L16.5 11h-2a1.5 1.5 0 0 1-1.492-1.347L13 9.5v-2A1.5 1.5 0 0 1 14.5 6h2zM7.5 7a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5zm7 0a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5z"
          ></path>
        </svg>
      );
    case "toggleAutoLayoutOff":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M9.5 7h-2a.5.5 0 0 0-.5.5v9a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5m-2-1A1.5 1.5 0 0 0 6 7.5v9A1.5 1.5 0 0 0 7.5 18h2a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 9.5 6zm9 1h-2a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5m-2-1A1.5 1.5 0 0 0 13 7.5v2a1.5 1.5 0 0 0 1.5 1.5h2A1.5 1.5 0 0 0 18 9.5v-2A1.5 1.5 0 0 0 16.5 6zm1.5 7.5a.5.5 0 0 0-1 0V15h-1.5a.5.5 0 0 0 0 1H15v1.5a.5.5 0 0 0 1 0V16h1.5a.5.5 0 0 0 0-1H16z"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "toggleAutoLayoutOn":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M9.5 7h-2a.5.5 0 0 0-.5.5v9a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5m-2-1A1.5 1.5 0 0 0 6 7.5v9A1.5 1.5 0 0 0 7.5 18h2a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 9.5 6zm9 1h-2a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5m-2-1A1.5 1.5 0 0 0 13 7.5v2a1.5 1.5 0 0 0 1.5 1.5h2A1.5 1.5 0 0 0 18 9.5v-2A1.5 1.5 0 0 0 16.5 6zm3.384 8.32a.5.5 0 0 0-.768-.64l-2.15 2.58-1.112-1.114a.5.5 0 0 0-.708.708l1.5 1.5a.5.5 0 0 0 .738-.034z"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "resizeToFit":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M6.854 6.146a.5.5 0 1 0-.708.708L8.293 9H6.5a.5.5 0 0 0 0 1h3a.5.5 0 0 0 .5-.5v-3a.5.5 0 0 0-1 0v1.793zM9 15.707l-2.146 2.147a.5.5 0 0 1-.708-.708L8.293 15H6.5a.5.5 0 0 1 0-1h3a.5.5 0 0 1 .5.5v3a.5.5 0 0 1-1 0zm8.854-9.56a.5.5 0 0 0-.708 0L15 8.292V6.5a.5.5 0 0 0-1 0v3a.5.5 0 0 0 .5.5h3a.5.5 0 0 0 0-1h-1.793l2.147-2.146a.5.5 0 0 0 0-.708M15 15.706l2.146 2.147a.5.5 0 0 0 .708-.708L15.707 15H17.5a.5.5 0 0 0 0-1h-3a.5.5 0 0 0-.5.5v3a.5.5 0 0 0 1 0z"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "lockAspectRatio":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M7.5 7h9a.5.5 0 0 1 .5.5v9a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5v-9a.5.5 0 0 1 .5-.5M6 7.5A1.5 1.5 0 0 1 7.5 6h9A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5zM9.5 9a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 1 0V10h1.5a.5.5 0 0 0 0-1zm5.5 3.5a.5.5 0 0 0-1 0V14h-1.5a.5.5 0 0 0 0 1h2a.5.5 0 0 0 .5-.5z"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "gapHorizontal":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M7.5 7A1.5 1.5 0 0 1 9 8.5v7A1.5 1.5 0 0 1 7.5 17a.5.5 0 0 1-.1-.99l.2-.02a.5.5 0 0 0 .4-.49v-7a.5.5 0 0 0-.4-.49l-.2-.02A.5.5 0 0 1 7.5 7m9 0a.5.5 0 0 1 .1.99l-.2.02a.5.5 0 0 0-.4.49v7a.5.5 0 0 0 .4.49l.2.02a.5.5 0 0 1-.1.99 1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 16.5 7M12 11a1 1 0 1 1 0 2 1 1 0 0 1 0-2"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "gapVertical":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M7.5 7A1.5 1.5 0 0 1 9 8.5v7A1.5 1.5 0 0 1 7.5 17a.5.5 0 0 1-.1-.99l.2-.02a.5.5 0 0 0 .4-.49v-7a.5.5 0 0 0-.4-.49l-.2-.02A.5.5 0 0 1 7.5 7m9 0a.5.5 0 0 1 .1.99l-.2.02a.5.5 0 0 0-.4.49v7a.5.5 0 0 0 .4.49l.2.02a.5.5 0 0 1-.1.99 1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 16.5 7M12 11a1 1 0 1 1 0 2 1 1 0 0 1 0-2"
            clipRule="evenodd"
            transform="rotate(90 12 12)"
          ></path>
        </svg>
      );
    case "listSpacingHorizontal":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <g transform="rotate(90 12 12)">
            <rect
              x="8.5"
              y="6.5"
              width="7"
              height="3"
              rx="0.5"
              fill="none"
              stroke="currentColor"
            ></rect>
            <path
              d="M6.5 12h11"
              stroke="currentColor"
              strokeLinecap="round"
            ></path>
            <rect
              x="8.5"
              y="14.5"
              width="7"
              height="3"
              rx="0.5"
              fill="none"
              stroke="currentColor"
            ></rect>
          </g>
        </svg>
      );
    case "listSpacingVertical":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M16 9a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1zm-2 0h1V7H9v2zm4 3a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1 0-1h11a.5.5 0 0 1 .5.5m-3 6a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1zm0-1H9v-2h6z"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "paddingHorizontal":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M16.5 6A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5v-9A1.5 1.5 0 0 1 7.5 6zm-9 1a.5.5 0 0 0-.5.5v9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5zm2 2a.5.5 0 0 1 .5.5v5a.5.5 0 0 1-1 0v-5a.5.5 0 0 1 .5-.5m5 0a.5.5 0 0 1 .5.5v5a.5.5 0 0 1-1 0v-5a.5.5 0 0 1 .5-.5"
          ></path>
        </svg>
      );
    case "paddingVertical":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M6 7.5A1.5 1.5 0 0 1 7.5 6h9A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5zm1 9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5zm2-2a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 0 1h-5a.5.5 0 0 1-.5-.5m0-5a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 0 1h-5a.5.5 0 0 1-.5-.5"
          ></path>
        </svg>
      );
    case "paddingLeft":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M16.5 6A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5v-9A1.5 1.5 0 0 1 7.5 6zm-9 1a.5.5 0 0 0-.5.5v9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5zm1 1a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-1 0v-7a.5.5 0 0 1 .5-.5"
          ></path>
        </svg>
      );
    case "paddingRight":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M16.5 6A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5v-9A1.5 1.5 0 0 1 7.5 6zm-9 1a.5.5 0 0 0-.5.5v9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5zm8 1a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-1 0v-7a.5.5 0 0 1 .5-.5"
          ></path>
        </svg>
      );
    case "paddingTop":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M6 7.5A1.5 1.5 0 0 1 7.5 6h9A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5zm1 9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5zm1-8a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1-.5-.5"
          ></path>
        </svg>
      );
    case "paddingBottom":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M16.5 6A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5v-9A1.5 1.5 0 0 1 7.5 6zm-9 1a.5.5 0 0 0-.5.5v9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5zm8 8a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1z"
          ></path>
        </svg>
      );
    case "paddingIndependent":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M6 7.5A1.5 1.5 0 0 1 7.5 6h9A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5zm1 9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5zm8-6.5a.5.5 0 0 1 1 0v4a.5.5 0 0 1-1 0zm-5.5 5.5a.5.5 0 0 1 .5-.5h4a.5.5 0 0 1 0 1h-4a.5.5 0 0 1-.5-.5m0-7A.5.5 0 0 1 10 8h4a.5.5 0 0 1 0 1h-4a.5.5 0 0 1-.5-.5M8 10a.5.5 0 0 1 1 0v4a.5.5 0 0 1-1 0z"
          ></path>
        </svg>
      );
    case "layoutWrap":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M12 7h2c1.933 0 3.5 1.567 3.5 3.5S15.933 14 14 14H8.707l2.147 2.146-.708.708-3-3-.353-.354.353-.354 3-3 .708.708L8.707 13H14c1.38 0 2.5-1.12 2.5-2.5S15.38 8 14 8h-2z"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "gridAutoPosition":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M15.25 7a2.75 2.75 0 0 1 0 5.5h-6.5a1.75 1.75 0 1 0 0 3.5h7.519c.009 0 .013-.011.007-.018l-1.13-1.128a.5.5 0 1 1 .708-.707l2 2a.5.5 0 0 1 0 .707l-2 2a.5.5 0 0 1-.707-.707l1.129-1.13a.01.01 0 0 0-.007-.017H8.75a2.75 2.75 0 0 1 0-5.5h6.5a1.75 1.75 0 0 0 0-3.5H6.5a.5.5 0 0 1 0-1z"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "sliders":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M8.5 18a.5.5 0 0 0 .5-.5v-1.55a2.5 2.5 0 0 0 0-4.9V6.5a.5.5 0 0 0-1 0v4.55a2.501 2.501 0 0 0 0 4.9v1.55a.5.5 0 0 0 .5.5m7 0a.5.5 0 0 0 .5-.5v-4.55a2.501 2.501 0 0 0 0-4.9V6.5a.5.5 0 0 0-1 0v1.55a2.5 2.5 0 0 0 0 4.9v4.55a.5.5 0 0 0 .5.5m0-6a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3m-7 3a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3"
          ></path>
        </svg>
      );
    case "textResizeAutoWidth":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon, currentColor))"
            fillRule="evenodd"
            d="M7 6.5a.5.5 0 0 0-1 0v10a.5.5 0 0 0 1 0zm7.853 1.646a.5.5 0 1 0-.707.708L16.293 11H9.5a.5.5 0 0 0 0 1h6.793l-2.147 2.146a.5.5 0 0 0 .707.708l3-3a.5.5 0 0 0 0-.708z"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "textResizeAutoHeight":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon, currentColor))"
            fillRule="evenodd"
            d="M6.5 6a.5.5 0 0 1 .5.5v10a.5.5 0 0 1-1 0v-10a.5.5 0 0 1 .5-.5m3 4h5a.5.5 0 1 0 0-1h-5a.5.5 0 0 0 0 1m5 2h-5a.5.5 0 1 1 0-1h5a.5.5 0 1 1 0 1M9 13.5a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 0 1h-3a.5.5 0 0 1-.5-.5m9-7a.5.5 0 0 0-1 0v10a.5.5 0 0 0 1 0z"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "textResizeFixed":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon, currentColor))"
            fillRule="evenodd"
            d="M7 7.5a.5.5 0 0 1 .5-.5h9a.5.5 0 0 1 .5.5v8a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5zM7.5 6A1.5 1.5 0 0 0 6 7.5v8A1.5 1.5 0 0 0 7.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 16.5 6zm7 4h-5a.5.5 0 1 1 0-1h5a.5.5 0 1 1 0 1m-5 2h5a.5.5 0 1 0 0-1h-5a.5.5 0 0 0 0 1m0 1a.5.5 0 0 0 0 1h3a.5.5 0 0 0 0-1z"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "sizingWidthFixed":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M16.5 8.5a.5.5 0 0 1 .5.5v5a.5.5 0 1 1-1 0v-2H7v2a.5.5 0 0 1-1 0V9a.5.5 0 0 1 1 0v2h9V9a.5.5 0 0 1 .5-.5"
          ></path>
        </svg>
      );
    case "sizingWidthHug":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M7.146 8.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .707l-3 3a.5.5 0 1 1-.708-.707L9.793 11.5 7.146 8.854a.5.5 0 0 1 0-.708m9.708 0a.5.5 0 0 1 0 .708L14.207 11.5l2.647 2.646a.5.5 0 0 1-.708.707l-3-3a.5.5 0 0 1 0-.707l3-3a.5.5 0 0 1 .708 0"
          ></path>
        </svg>
      );
    case "sizingWidthFill":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M9.354 8.146a.5.5 0 0 1 0 .708L7.207 11h9.586l-2.146-2.146a.5.5 0 0 1 .707-.708l3 3a.5.5 0 0 1 0 .707l-3 3a.5.5 0 0 1-.708-.707L16.793 12H7.207l2.147 2.146a.5.5 0 0 1-.708.708l-3-3a.5.5 0 0 1 0-.708l3-3a.5.5 0 0 1 .708 0"
          ></path>
        </svg>
      );
    case "sizingHeightFixed":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M8.5 6.5A.5.5 0 0 1 9 6h5a.5.5 0 0 1 0 1h-2v9h2a.5.5 0 0 1 0 1H9a.5.5 0 0 1 0-1h2V7H9a.5.5 0 0 1-.5-.5"
          ></path>
        </svg>
      );
    case "sizingHeightHug":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M14.854 7.146a.5.5 0 0 1 0 .708l-3 3a.5.5 0 0 1-.708 0l-3-3a.5.5 0 1 1 .708-.708L11.5 9.793l2.646-2.647a.5.5 0 0 1 .707 0m0 9.708a.5.5 0 0 1-.708 0L11.5 14.207l-2.646 2.647a.5.5 0 0 1-.708-.708l3-3a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708"
          ></path>
        </svg>
      );
    case "sizingHeightFill":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M14.854 14.146a.5.5 0 0 1 0 .707l-3 3a.5.5 0 0 1-.708 0l-3-3a.5.5 0 1 1 .708-.707L11 16.293V7.707L8.854 9.854a.5.5 0 0 1-.708-.708l3-3a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L12 7.707v8.586l2.146-2.147a.5.5 0 0 1 .708 0"
          ></path>
        </svg>
      );
    case "sizingMinWidth":
      return (
        <svg
          width="16"
          height="16"
          fill="none"
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path fill="currentColor" d="M7 2h1v11H7z"></path>
          <path
            fill="currentColor"
            d="M2.854 4.646 5.707 7.5l-2.853 2.854-.708-.708L3.793 8H0V7h3.793L2.146 5.354zM11.207 8l1.647 1.646-.708.708L9.293 7.5l2.853-2.854.708.708L11.207 7H15v1z"
          ></path>
        </svg>
      );
    case "sizingMaxWidth":
      return (
        <svg
          width="16"
          height="16"
          fill="none"
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path fill="currentColor" d="M1 1.5h1v12H1zm13 0h1v12h-1z"></path>
          <path
            fill="currentColor"
            d="m4.207 8 1.647 1.646-.708.708L2.293 7.5l2.853-2.854.708.708L4.207 7h7.586l-1.647-1.646.708-.708L13.707 7.5l-2.853 2.854-.708-.708L11.793 8z"
          ></path>
        </svg>
      );
    case "sizingMinHeight":
      return (
        <svg
          width="16"
          height="16"
          fill="none"
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path fill="currentColor" d="M13.5 7v1h-12V7z"></path>
          <path
            fill="currentColor"
            d="M10.354 2.854 7.5 5.707 4.646 2.854l.708-.708L7 3.793V0h1v3.793l1.646-1.647zM7 11.207l-1.646 1.647-.708-.708L7.5 9.293l2.854 2.853-.708.708L8 11.207V15H7z"
          ></path>
        </svg>
      );
    case "sizingMaxHeight":
      return (
        <svg
          width="16"
          height="16"
          fill="none"
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path fill="currentColor" d="M13.5 1v1h-12V1zm0 13v1h-12v-1z"></path>
          <path
            fill="currentColor"
            d="M7 4.207 5.354 5.854l-.708-.708L7.5 2.293l2.854 2.853-.708.708L8 4.207v7.586l1.646-1.647.708.708L7.5 13.707l-2.854-2.853.708-.708L7 11.793z"
          ></path>
        </svg>
      );
    case "variableNumber":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M16 6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM8 7a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1zm3.05 2.002a.5.5 0 0 1 .448.547l-.045.452h1.495l.055-.55a.5.5 0 0 1 .995.098l-.045.452h.547a.5.5 0 1 1 0 1h-.648l-.199 2h.847a.5.5 0 1 1 0 1h-.948l-.054.548a.501.501 0 0 1-.995-.098l.044-.45h-1.495l-.054.548a.501.501 0 0 1-.995-.098l.044-.45H9.5a.5.5 0 0 1 0-1h.647l.2-2H9.5a.5.5 0 0 1 0-1h.948l.055-.55a.5.5 0 0 1 .546-.449m.302 1.999-.199 2h1.494l.2-2z"
          ></path>
        </svg>
      );
    case "layoutGuideVariable":
    case "layoutDimensionVariable":
      return (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="12"
          height="12"
          viewBox="0 0 12 12"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            fillRule={name === "layoutGuideVariable" ? "evenodd" : undefined}
            d="m2 3.693 4-2.31 4 2.31v4.619l-4 2.31-4-2.31zM6 .23l5 2.887V8.89l-5 2.887L1 8.89V3.116zM7 6c0 .553-.448 1-1 1-.552 0-1-.447-1-1 0-.552.448-1 1-1 .552 0 1 .448 1 1"
          ></path>
        </svg>
      );
    case "caretDown":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M9.146 11.146a.5.5 0 0 1 .708 0l1.646 1.647 1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "close":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M16.854 7.146a.5.5 0 0 1 0 .707L12.707 12l4.147 4.146a.5.5 0 0 1-.708.707L12 12.708l-4.146 4.147a.5.5 0 1 1-.708-.708L11.293 12 7.146 7.854a.5.5 0 0 1 .708-.708L12 11.293l4.146-4.147a.5.5 0 0 1 .708 0"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "checkSmall":
      return (
        <svg
          width="16"
          height="16"
          fill="none"
          viewBox="0 0 16 16"
          data-fpl-icon-size="16"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon, currentColor))"
            d="M11.584 3.723a.5.5 0 0 1 .832.554l-5 7.5a.502.502 0 0 1-.77.077l-3-3a.5.5 0 0 1 .708-.708l2.568 2.569z"
          ></path>
        </svg>
      );
    case "searchSmall":
      return (
        <svg viewBox="0 0 11 11" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M6.453 7.16C5.776 7.687 4.924 8 4 8 1.79 8 0 6.21 0 4c0-2.21 1.79-4 4-4 2.21 0 4 1.79 4 4 0 .924-.314 1.776-.84 2.453l3.194 3.193-.708.707zM7 4c0 1.657-1.343 3-3 3-1.657 0-3-1.343-3-3 0-1.657 1.343-3 3-3 1.657 0 3 1.343 3 3"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "plus":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M11.5 6a.5.5 0 0 1 .5.5V11h4.5a.5.5 0 0 1 0 1H12v4.5a.5.5 0 0 1-1 0V12H6.5a.5.5 0 0 1 0-1H11V6.5a.5.5 0 0 1 .5-.5"
            clipRule="evenodd"
          ></path>
        </svg>
      );
    case "checkboxCheck":
      return (
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M5.00012 8.5L7.5 11L11.5 5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            shapeRendering="geometricPrecision"
          ></path>
        </svg>
      );
    case "trackClose":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M7.146 7.146a.5.5 0 0 1 .708 0L12 11.293l4.146-4.147a.5.5 0 0 1 .708.708L12.707 12l4.147 4.146a.5.5 0 0 1-.708.708L12 12.707l-4.146 4.147a.5.5 0 0 1-.708-.708L11.293 12 7.146 7.854a.5.5 0 0 1 0-.708"
          ></path>
        </svg>
      );
    case "trackAdd":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M11.5 6a.5.5 0 0 1 .5.5V11h4.5a.5.5 0 0 1 0 1H12v4.5a.5.5 0 0 1-1 0V12H6.5a.5.5 0 0 1 0-1H11V6.5a.5.5 0 0 1 .5-.5"
          ></path>
        </svg>
      );
    case "trackRemove":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M6 11.5a.5.5 0 0 1 .5-.5h11a.5.5 0 0 1 0 1h-11a.5.5 0 0 1-.5-.5"
          ></path>
        </svg>
      );
    case "trackDrag":
      return (
        <svg
          width="16"
          height="16"
          fill="none"
          viewBox="0 0 16 16"
          data-fpl-icon-size="16"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M11 10.5a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1 0-1h5a.5.5 0 0 1 .5.5m0-3a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1 0-1h5a.5.5 0 0 1 .5.5m0-3a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1 0-1h5a.5.5 0 0 1 .5.5"
          ></path>
        </svg>
      );
    case "trackCaret":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M9.146 11.146a.5.5 0 0 1 .708 0l1.646 1.647 1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708"
          ></path>
        </svg>
      );
    case "trackCheck":
      return (
        <svg
          width="16"
          height="16"
          fill="none"
          viewBox="0 0 16 16"
          data-fpl-icon-size="16"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M11.584 3.723a.5.5 0 0 1 .832.554l-5 7.5a.502.502 0 0 1-.77.077l-3-3a.5.5 0 0 1 .708-.708l2.568 2.569z"
          ></path>
        </svg>
      );
    case "trackColumnFixed":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M16.5 8.5a.5.5 0 0 1 .5.5v5a.5.5 0 1 1-1 0v-2H7v2a.5.5 0 0 1-1 0V9a.5.5 0 0 1 1 0v2h9V9a.5.5 0 0 1 .5-.5"
          ></path>
        </svg>
      );
    case "columnFixed":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M16.5 8.5a.5.5 0 0 1 .5.5v5a.5.5 0 1 1-1 0v-2H7v2a.5.5 0 0 1-1 0V9a.5.5 0 0 1 1 0v2h9V9a.5.5 0 0 1 .5-.5"
          ></path>
        </svg>
      );
    case "trackColumnHug":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M7.146 8.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .707l-3 3a.5.5 0 1 1-.708-.707L9.793 11.5 7.146 8.854a.5.5 0 0 1 0-.708m9.708 0a.5.5 0 0 1 0 .708L14.207 11.5l2.647 2.646a.5.5 0 0 1-.708.707l-3-3a.5.5 0 0 1 0-.707l3-3a.5.5 0 0 1 .708 0"
          ></path>
        </svg>
      );
    case "columnHug":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M7.146 8.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .707l-3 3a.5.5 0 1 1-.708-.707L9.793 11.5 7.146 8.854a.5.5 0 0 1 0-.708m9.708 0a.5.5 0 0 1 0 .708L14.207 11.5l2.647 2.646a.5.5 0 0 1-.708.707l-3-3a.5.5 0 0 1 0-.707l3-3a.5.5 0 0 1 .708 0"
          ></path>
        </svg>
      );
    case "trackColumnFill":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M9.354 8.146a.5.5 0 0 1 0 .708L7.207 11h9.586l-2.146-2.146a.5.5 0 0 1 .707-.708l3 3a.5.5 0 0 1 0 .707l-3 3a.5.5 0 0 1-.708-.707L16.793 12H7.207l2.147 2.146a.5.5 0 0 1-.708.708l-3-3a.5.5 0 0 1 0-.708l3-3a.5.5 0 0 1 .708 0"
          ></path>
        </svg>
      );
    case "columnFill":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M9.354 8.146a.5.5 0 0 1 0 .708L7.207 11h9.586l-2.146-2.146a.5.5 0 0 1 .707-.708l3 3a.5.5 0 0 1 0 .707l-3 3a.5.5 0 0 1-.708-.707L16.793 12H7.207l2.147 2.146a.5.5 0 0 1-.708.708l-3-3a.5.5 0 0 1 0-.708l3-3a.5.5 0 0 1 .708 0"
          ></path>
        </svg>
      );
    case "trackRowFixed":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M8.5 6.5A.5.5 0 0 1 9 6h5a.5.5 0 0 1 0 1h-2v9h2a.5.5 0 0 1 0 1H9a.5.5 0 0 1 0-1h2V7H9a.5.5 0 0 1-.5-.5"
          ></path>
        </svg>
      );
    case "rowFixed":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M8.5 6.5A.5.5 0 0 1 9 6h5a.5.5 0 0 1 0 1h-2v9h2a.5.5 0 0 1 0 1H9a.5.5 0 0 1 0-1h2V7H9a.5.5 0 0 1-.5-.5"
          ></path>
        </svg>
      );
    case "trackRowHug":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M14.854 7.146a.5.5 0 0 1 0 .708l-3 3a.5.5 0 0 1-.708 0l-3-3a.5.5 0 1 1 .708-.708L11.5 9.793l2.646-2.647a.5.5 0 0 1 .707 0m0 9.708a.5.5 0 0 1-.708 0L11.5 14.207l-2.646 2.647a.5.5 0 0 1-.708-.708l3-3a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708"
          ></path>
        </svg>
      );
    case "rowHug":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M14.854 7.146a.5.5 0 0 1 0 .708l-3 3a.5.5 0 0 1-.708 0l-3-3a.5.5 0 1 1 .708-.708L11.5 9.793l2.646-2.647a.5.5 0 0 1 .707 0m0 9.708a.5.5 0 0 1-.708 0L11.5 14.207l-2.646 2.647a.5.5 0 0 1-.708-.708l3-3a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708"
          ></path>
        </svg>
      );
    case "trackRowFill":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M14.854 14.146a.5.5 0 0 1 0 .707l-3 3a.5.5 0 0 1-.708 0l-3-3a.5.5 0 1 1 .708-.707L11 16.293V7.707L8.854 9.854a.5.5 0 0 1-.708-.708l3-3a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L12 7.707v8.586l2.146-2.147a.5.5 0 0 1 .708 0"
          ></path>
        </svg>
      );
    case "rowFill":
      return (
        <svg
          width="24"
          height="24"
          fill="none"
          viewBox="0 0 24 24"
          data-fpl-icon-size="24"
          aria-hidden="true"
        >
          <path
            fill="var(--fpl-icon-color, var(--color-icon))"
            d="M14.854 14.146a.5.5 0 0 1 0 .707l-3 3a.5.5 0 0 1-.708 0l-3-3a.5.5 0 1 1 .708-.707L11 16.293V7.707L8.854 9.854a.5.5 0 0 1-.708-.708l3-3a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L12 7.707v8.586l2.146-2.147a.5.5 0 0 1 .708 0"
          ></path>
        </svg>
      );
    case "gridColumn":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M10 7.5v9c0 .276-.224.5-.5.5h-2c-.276 0-.5-.224-.5-.5v-9c0-.276.224-.5.5-.5h2c.276 0 .5.224.5.5M9.5 6c.828 0 1.5.672 1.5 1.5v9c0 .828-.672 1.5-1.5 1.5h-2c-.828 0-1.5-.672-1.5-1.5v-9C6 6.672 6.672 6 7.5 6zM17 7.5v9c0 .276-.224.5-.5.5h-2c-.276 0-.5-.224-.5-.5v-9c0-.276.224-.5.5-.5h2c.276 0 .5.224.5.5M16.5 6c.828 0 1.5.672 1.5 1.5v9c0 .828-.672 1.5-1.5 1.5h-2c-.828 0-1.5-.672-1.5-1.5v-9c0-.828.672-1.5 1.5-1.5z"
          />
        </svg>
      );
    case "gridRow":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M7.5 7h9c.276 0 .5.224.5.5v2c0 .276-.224.5-.5.5h-9c-.276 0-.5-.224-.5-.5v-2c0-.276.224-.5.5-.5M6 7.5C6 6.672 6.672 6 7.5 6h9c.828 0 1.5.672 1.5 1.5v2c0 .828-.672 1.5-1.5 1.5h-9C6.672 11 6 10.328 6 9.5zM7.5 14h9c.276 0 .5.224.5.5v2c0 .276-.224.5-.5.5h-9c-.276 0-.5-.224-.5-.5v-2c0-.276.224-.5.5-.5m-1.5.5c0-.828.672-1.5 1.5-1.5h9c.828 0 1.5.672 1.5 1.5v2c0 .828-.672 1.5-1.5 1.5h-9c-.828 0-1.5-.672-1.5-1.5z"
          />
        </svg>
      );
    case "gridChevron":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M9.146 11.146a.5.5 0 0 1 .708 0l1.646 1.647 1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708"
          />
        </svg>
      );
    case "detach":
      return (
        <svg
          width="16"
          height="16"
          fill="none"
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M4.465 8a.5.5 0 0 1 .707.708l-.732.732a1.5 1.5 0 1 0 2.121 2.121l.732-.732a.5.5 0 0 1 .707.707l-.732.732a2.5 2.5 0 0 1-3.535-3.535zM3.147 3.148a.5.5 0 0 1 .629-.064l.078.064 9 9 .064.078a.5.5 0 0 1-.693.694l-.078-.065-9-9-.065-.078a.5.5 0 0 1 .065-.629m5.586.586a2.5 2.5 0 1 1 3.535 3.535l-.732.733a.5.5 0 0 1-.707-.707l.732-.733A1.5 1.5 0 0 0 9.44 4.44l-.733.732A.5.5 0 0 1 8 4.465z"
          ></path>
        </svg>
      );
    default:
      return null;
  }
}
