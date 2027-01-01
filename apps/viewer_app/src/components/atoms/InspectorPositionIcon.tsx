// Exact native Position glyphs, expressed as JSX; no runtime markup transport.
const icons = {
  appearanceCornerRadius: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M6.5 14a.5.5 0 0 1 .5.5v.6c0 .428 0 .72.019.945.017.219.05.331.09.41.096.187.249.34.437.436.078.04.19.073.41.09.224.019.516.019.944.019h.6a.5.5 0 0 1 0 1h-.621c-.402 0-.734 0-1.005-.023-.281-.022-.54-.071-.782-.195a2 2 0 0 1-.874-.874c-.124-.242-.173-.501-.196-.782A13 13 0 0 1 6 15.121V14.5a.5.5 0 0 1 .5-.5m11 0a.5.5 0 0 1 .5.5v.621c0 .402 0 .734-.023 1.005-.022.281-.071.54-.195.782a2 2 0 0 1-.874.874c-.242.124-.501.173-.782.195-.27.023-.603.023-1.005.023H14.5a.5.5 0 0 1 0-1h.6c.428 0 .72 0 .945-.019.219-.018.331-.05.41-.09a1 1 0 0 0 .436-.437c.04-.078.073-.19.09-.41.019-.224.019-.516.019-.944v-.6a.5.5 0 0 1 .5-.5m-8-8a.5.5 0 0 1 0 1h-.6c-.428 0-.719 0-.944.019-.22.017-.332.05-.41.09a1 1 0 0 0-.437.437c-.04.078-.073.19-.09.41C7 8.18 7 8.471 7 8.9v.6a.5.5 0 0 1-1 0v-.621c0-.402 0-.734.022-1.005.023-.281.072-.54.196-.782a2 2 0 0 1 .874-.874c.242-.124.501-.173.782-.196C8.144 6 8.477 6 8.88 6zm5.621 0c.402 0 .734 0 1.005.022.281.023.54.072.782.196a2 2 0 0 1 .874.874c.124.242.173.501.195.782.023.27.023.603.023 1.005V9.5a.5.5 0 0 1-1 0v-.6c0-.428 0-.72-.019-.945-.018-.219-.05-.33-.09-.41a1 1 0 0 0-.437-.436c-.078-.04-.19-.073-.41-.09A13 13 0 0 0 15.1 7h-.6a.5.5 0 0 1 0-1z"
      ></path>
    </svg>
  ),
  editObject: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M8 9a1 1 0 1 1 0-2 1 1 0 0 1 0 2m1 .732A2 2 0 0 0 9.732 9h4.536c.175.304.428.557.732.732v4.536a2 2 0 0 0-.732.732H9.732A2 2 0 0 0 9 14.268zM16 14a2 2 0 1 1-2 2h-4a2 2 0 1 1-2-2v-4a2 2 0 1 1 2-2h4a2 2 0 1 1 2 2zm0-5a1 1 0 1 0 0-2 1 1 0 0 0 0 2m0 6a1 1 0 1 0 0 2 1 1 0 0 0 0-2m-8 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  vectorMirrorNone: (
    <svg width="24" height="24" fill="none" viewBox="0 0 24 24">
      <path
        fill="currentColor"
        d="M9 7a2 2 0 0 1 1.935 1.5H18a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5h-7.065A2 2 0 0 1 9 11c-.37 0-.717-.103-1.015-.28L6 12.708v.793a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5h.793l1.985-1.986A2 2 0 0 1 9 7m0 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2"
      ></path>
      <path
        fill="var(--figma-position-icon-tertiary, rgba(255,255,255,.42))"
        fillRule="evenodd"
        d="M6.734 11.973a16 16 0 0 0-.223.922 28 28 0 0 0-.398 2.452 31 31 0 0 0-.105 1.034l-.005.061-.001.016v.003L6 16.463l.499.037-.5-.035a.5.5 0 0 0 .981.17l.018-.1v-.017l.003-.022.003-.034v-.003l.018-.214a27 27 0 0 1 .466-3.14c.183-.854.42-1.672.715-2.27a2 2 0 0 1-.22-.112zM10.937 9.5c-.08.313-.235.597-.444.83.41.17.826.4 1.245.68.94.626 1.848 1.47 2.646 2.33a28 28 0 0 1 2.647 3.357l.021.032.016.024.009.014.002.003.063.08a.5.5 0 0 0 .825-.53l-.046-.09-.002-.003h-.001l-.002-.003-.003-.006-.007-.011-.018-.027-.023-.035-.003-.004q-.052-.08-.15-.224a29 29 0 0 0-2.596-3.257c-.827-.89-1.794-1.796-2.823-2.482A8.6 8.6 0 0 0 11.09 9.5z"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  vectorMirrorAngle: (
    <svg width="24" height="24" fill="none" viewBox="0 0 24 24">
      <path
        fill="currentColor"
        d="M9 7a2 2 0 0 1 1.935 1.5H18a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5h-7.065a1.999 1.999 0 0 1-3.87 0H6a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5h1.065A2 2 0 0 1 9 7m0 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2"
      ></path>
      <path
        fill="var(--figma-position-icon-tertiary, rgba(255,255,255,.42))"
        fillRule="evenodd"
        d="M6.218 9.5q-.15.21-.269.44c-.41.779-.641 1.784-.775 2.74a21 21 0 0 0-.186 2.642 24 24 0 0 0 .015 1.17v.01l.002.018v.005l.499-.025-.5.026a.5.5 0 0 0 .995.05l.005-.102-.001-.004v-.015l-.001-.016L6 16.396l-.007-.231c-.005-.2-.009-.487-.005-.831.008-.691.048-1.606.176-2.515.129-.918.341-1.788.67-2.415q.173-.327.366-.531a2 2 0 0 1-.137-.373zm4.72 0q-.043.16-.109.31c2.52.589 4.19 1.928 5.284 3.257.735.894 1.213 1.79 1.507 2.461a9 9 0 0 1 .376 1.024l.015.053.003.012v.002l.034.095A.5.5 0 0 0 19 16.48l-.015-.1v-.003l-.002-.007-.005-.02-.011-.04-.01-.032a7 7 0 0 0-.077-.256 10 10 0 0 0-.344-.895 11.6 11.6 0 0 0-1.65-2.695 10.4 10.4 0 0 0-3.84-2.933z"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  vectorMirrorAngleAndLength: (
    <svg width="24" height="24" fill="none" viewBox="0 0 24 24">
      <path
        fill="currentColor"
        d="M12 7a2 2 0 0 1 1.935 1.5H18a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5h-4.065a1.999 1.999 0 0 1-3.87 0H6a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5h4.065A2 2 0 0 1 12 7m0 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2"
      ></path>
      <path
        fill="var(--figma-position-icon-tertiary, rgba(255,255,255,.42))"
        fillRule="evenodd"
        d="M8.616 9.5c-1.158.785-1.95 1.927-2.483 3.033a12.7 12.7 0 0 0-.918 2.686 13 13 0 0 0-.201 1.136l-.005.038-.004.032-.002.018v.006l-.001.002.498.049-.498-.048a.5.5 0 0 0 .996.096v-.016l.004-.028.004-.027q.009-.077.031-.224c.03-.195.078-.477.154-.816.153-.679.413-1.577.843-2.47.637-1.322 1.616-2.584 3.139-3.152a2 2 0 0 1-.11-.315zm5.321 0a2 2 0 0 1-.11.315c1.523.569 2.502 1.83 3.139 3.152.43.893.69 1.791.842 2.47a12 12 0 0 1 .186 1.04l.003.027.004.028v.016l.021.1a.5.5 0 0 0 .976-.196l-.498.048.498-.049-.001-.002v-.006l-.002-.018q0-.014-.004-.032l-.005-.038-.034-.253a13 13 0 0 0-.167-.883 12.7 12.7 0 0 0-.918-2.686c-.533-1.106-1.325-2.248-2.483-3.033z"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  positionLeft: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M17.25 10a.75.75 0 0 0 .75-.75v-.5a.75.75 0 0 0-.75-.75h-8.5a.75.75 0 0 0-.75.75v.5c0 .414.336.75.75.75zm-4 5a.75.75 0 0 0 .75-.75v-.5a.75.75 0 0 0-.75-.75h-4.5a.75.75 0 0 0-.75.75v.5c0 .414.336.75.75.75z"
        clipRule="evenodd"
      ></path>
      <path
        fill="var(--figma-position-icon-tertiary, rgba(255,255,255,0.42))"
        d="M6 17.5a.5.5 0 0 1-1 0v-12a.5.5 0 0 1 1 0z"
      ></path>
    </svg>
  ),
  positionCenterX: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M17.25 10a.75.75 0 0 0 .75-.75v-.5a.75.75 0 0 0-.75-.75h-9.5a.75.75 0 0 0-.75.75v.5c0 .414.336.75.75.75zm-2 5a.75.75 0 0 0 .75-.75v-.5a.75.75 0 0 0-.75-.75h-5.5a.75.75 0 0 0-.75.75v.5c0 .414.336.75.75.75z"
        clipRule="evenodd"
      ></path>
      <path
        fill="var(--figma-position-icon-tertiary, rgba(255,255,255,0.42))"
        fillRule="evenodd"
        d="M13 17.5a.5.5 0 0 1-1 0V15h1zm0-4.5v-3h-1v3zm0-7.5V8h-1V5.5a.5.5 0 0 1 1 0"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  positionRight: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M6.75 10A.75.75 0 0 1 6 9.25v-.5A.75.75 0 0 1 6.75 8h8.5a.75.75 0 0 1 .75.75v.5a.75.75 0 0 1-.75.75zm4 5a.75.75 0 0 1-.75-.75v-.5a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 .75.75v.5a.75.75 0 0 1-.75.75z"
        clipRule="evenodd"
      ></path>
      <path
        fill="var(--figma-position-icon-tertiary, rgba(255,255,255,0.42))"
        d="M18 17.5a.5.5 0 0 0 1 0v-12a.5.5 0 0 0-1 0z"
      ></path>
    </svg>
  ),
  positionTop: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M10 17.25a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1-.75-.75v-8.5A.75.75 0 0 1 8.75 8h.5a.75.75 0 0 1 .75.75zm5-4a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1-.75-.75v-4.5a.75.75 0 0 1 .75-.75h.5a.75.75 0 0 1 .75.75z"
        clipRule="evenodd"
      ></path>
      <path
        fill="var(--figma-position-icon-tertiary, rgba(255,255,255,0.42))"
        d="M17.5 6a.5.5 0 0 0 0-1h-12a.5.5 0 0 0 0 1z"
      ></path>
    </svg>
  ),
  positionCenterY: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M10 6.75A.75.75 0 0 0 9.25 6h-.5a.75.75 0 0 0-.75.75v9.5c0 .414.336.75.75.75h.5a.75.75 0 0 0 .75-.75zm5 2a.75.75 0 0 0-.75-.75h-.5a.75.75 0 0 0-.75.75v5.5c0 .414.336.75.75.75h.5a.75.75 0 0 0 .75-.75z"
        clipRule="evenodd"
      ></path>
      <path
        fill="var(--figma-position-icon-tertiary, rgba(255,255,255,0.42))"
        fillRule="evenodd"
        d="M17.5 11a.5.5 0 0 1 0 1H15v-1zM13 11h-3v1h3zm-7.5 0H8v1H5.5a.5.5 0 0 1 0-1"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  positionBottom: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M10 6.75A.75.75 0 0 0 9.25 6h-.5a.75.75 0 0 0-.75.75v8.5c0 .414.336.75.75.75h.5a.75.75 0 0 0 .75-.75zm5 4a.75.75 0 0 0-.75-.75h-.5a.75.75 0 0 0-.75.75v4.5c0 .414.336.75.75.75h.5a.75.75 0 0 0 .75-.75z"
        clipRule="evenodd"
      ></path>
      <path
        fill="var(--figma-position-icon-tertiary, rgba(255,255,255,0.42))"
        d="M17.5 18a.5.5 0 0 1 0 1h-12a.5.5 0 0 1 0-1z"
      ></path>
    </svg>
  ),
  constraintLeft: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M16.5 8.5a.5.5 0 0 1 .5.5v5a.5.5 0 1 1-1 0v-2H7v2a.5.5 0 0 1-1 0V9a.5.5 0 0 1 1 0v2h9V9a.5.5 0 0 1 .5-.5"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  constraintRight: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M7.5 8.5A.5.5 0 0 0 7 9v5a.5.5 0 1 0 1 0v-2h9v2a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v2H8V9a.5.5 0 0 0-.5-.5"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  constraintCenterX: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M12.5 6.5a.5.5 0 0 0-1 0V11H7.75a.5.5 0 0 0 0 1h3.75v5.5a.5.5 0 0 0 1 0V12h3.75a.5.5 0 0 0 0-1H12.5z"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  constraintScaleX: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M6.5 8.5A.5.5 0 0 1 7 9v2h10V9a.5.5 0 0 1 1 0v5a.5.5 0 0 1-1 0v-2H7v2a.5.5 0 0 1-1 0V9a.5.5 0 0 1 .5-.5m3.354-2.354a.5.5 0 0 1 0 .708L8.707 8h1.793a.5.5 0 0 1 0 1h-3a.5.5 0 0 1-.5-.5v-3a.5.5 0 0 1 1 0v1.793l1.146-1.147a.5.5 0 0 1 .708 0m4.292 0a.5.5 0 0 1 .708 0L16 7.293V5.5a.5.5 0 0 1 1 0v3a.5.5 0 0 1-.5.5h-3a.5.5 0 0 1 0-1h1.793l-1.147-1.146a.5.5 0 0 1 0-.708"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  constraintTop: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M8.5 6.5A.5.5 0 0 1 9 6h5a.5.5 0 0 1 0 1h-2v9h2a.5.5 0 0 1 0 1H9a.5.5 0 0 1 0-1h2V7H9a.5.5 0 0 1-.5-.5"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  constraintBottom: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M8.5 17.5A.5.5 0 0 0 9 18h5a.5.5 0 0 0 0-1h-2V8h2a.5.5 0 0 0 0-1H9a.5.5 0 0 0 0 1h2v9H9a.5.5 0 0 0-.5.5"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  constraintCenterY: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M17.5 12.5a.5.5 0 0 0 0-1H13V7.75a.5.5 0 0 0-1 0v3.75H6.5a.5.5 0 0 0 0 1H12v3.75a.5.5 0 0 0 1 0V12.5z"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  constraintScaleY: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M8.5 6.5A.5.5 0 0 1 9 6h5a.5.5 0 0 1 0 1h-2v10h2a.5.5 0 0 1 0 1H9a.5.5 0 0 1 0-1h2V7H9a.5.5 0 0 1-.5-.5m7.354 3.354a.5.5 0 0 1-.708 0L14 8.707V10.5a.5.5 0 0 1-1 0v-3a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 0 1h-1.793l1.147 1.146a.5.5 0 0 1 0 .708m0 4.292a.5.5 0 0 1 0 .708L14.707 16H16.5a.5.5 0 0 1 0 1h-3a.5.5 0 0 1-.5-.5v-3a.5.5 0 0 1 1 0v1.793l1.146-1.147a.5.5 0 0 1 .708 0"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  rotationAngle: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M9 8.5a.5.5 0 0 0-1 0v7a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 0-1H13a4 4 0 0 0-4-4zM9 12v3h3a3 3 0 0 0-3-3"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  rotate90Right: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M10.233 6.474a2.5 2.5 0 0 1 3.535 0L15.293 8H14a.5.5 0 0 0 0 1h2.5a.5.5 0 0 0 .5-.5V6a.5.5 0 1 0-1 0v1.292l-1.525-1.525a3.5 3.5 0 0 0-4.95 0L7.147 8.146a.5.5 0 0 0 .707.707zm2.828 3.172a1.5 1.5 0 0 0-2.121 0l-3.293 3.293a1.5 1.5 0 0 0 0 2.121l3.293 3.293a1.5 1.5 0 0 0 2.12 0l3.294-3.293a1.5 1.5 0 0 0 0-2.121zm-1.414.707a.5.5 0 0 1 .707 0l3.293 3.293a.5.5 0 0 1 0 .707l-3.293 3.293a.5.5 0 0 1-.707 0l-3.293-3.293a.5.5 0 0 1 0-.707z"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  flipHorizontal: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M12.5 6.5a.5.5 0 0 0-1 0v11a.5.5 0 0 0 1 0zM6 9.104a.75.75 0 0 1 1.28-.53L10 11.292a1 1 0 0 1 0 1.414l-2.72 2.72a.75.75 0 0 1-1.28-.53zm1 .603v4.586L9.293 12zm11-.603a.75.75 0 0 0-1.28-.53L14 11.292a1 1 0 0 0 0 1.414l2.72 2.72a.75.75 0 0 0 1.28-.53zm-1 .603v4.586L14.707 12z"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  flipVertical: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M17.5 12.5a.5.5 0 0 0 0-1h-11a.5.5 0 0 0 0 1zM14.896 18a.75.75 0 0 0 .53-1.28L12.708 14a1 1 0 0 0-1.414 0l-2.72 2.72a.75.75 0 0 0 .53 1.28zm-.603-1H9.707L12 14.707zm.603-11a.75.75 0 0 1 .53 1.28L12.708 10a1 1 0 0 1-1.414 0l-2.72-2.72A.75.75 0 0 1 9.103 6zm-.603 1H9.707L12 9.293z"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  positionMoreActions: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M9 12.25c0 .414.336.75.75.75h5.5a.75.75 0 0 0 .75-.75v-.5a.75.75 0 0 0-.75-.75h-5.5a.75.75 0 0 0-.75.75z"
      ></path>
      <path
        fill="var(--figma-position-icon-tertiary, rgba(255,255,255,0.42))"
        fillRule="evenodd"
        d="M19 6.5a.5.5 0 0 0-.5-.5h-12a.5.5 0 0 0 0 1h12a.5.5 0 0 0 .5-.5m0 11a.5.5 0 0 0-.5-.5h-12a.5.5 0 0 0 0 1h12a.5.5 0 0 0 .5-.5"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  ignoreAutoLayout: (
    <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M6 7a1 1 0 0 1 1-1h2.5a.5.5 0 0 1 0 1H7v2.5a.5.5 0 0 1-1 0zm12 0a1 1 0 0 0-1-1h-2.5a.5.5 0 0 0 0 1H17v2.5a.5.5 0 0 0 1 0zM7 18a1 1 0 0 1-1-1v-2.5a.5.5 0 0 1 1 0V17h2.5a.5.5 0 0 1 0 1zm11-1a1 1 0 0 1-1 1h-2.5a.5.5 0 0 1 0-1H17v-2.5a.5.5 0 0 1 1 0zm-8-7h4v4h-4zm-1 0a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  caretDown: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M9.146 11.146a.5.5 0 0 1 .708 0l1.646 1.647 1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  moreTidy: (
    <svg className="design-position-more-menu-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        className="design-position-more-menu-icon-primary"
        fillRule="evenodd"
        d="M8 8.75A.75.75 0 0 1 8.75 8h6.5a.75.75 0 0 1 .75.75v.5a.75.75 0 0 1-.75.75h-6.5A.75.75 0 0 1 8 9.25zm0 3a.75.75 0 0 1 .75-.75h6.5a.75.75 0 0 1 .75.75v.5a.75.75 0 0 1-.75.75h-6.5a.75.75 0 0 1-.75-.75zM8.75 14a.75.75 0 0 0-.75.75v.5c0 .414.336.75.75.75h6.5a.75.75 0 0 0 .75-.75v-.5a.75.75 0 0 0-.75-.75z"
        clipRule="evenodd"
      ></path>
      <path
        className="design-position-more-menu-icon-tertiary"
        fillRule="evenodd"
        d="M6.5 6h11a.5.5 0 0 1 .5.5v11a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5v-11a.5.5 0 0 1 .5-.5M5 6.5A1.5 1.5 0 0 1 6.5 5h11A1.5 1.5 0 0 1 19 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 17.5z"
        clipRule="evenodd"
      ></path>
    </svg>
  ),
  moreVertical: (
    <svg className="design-position-more-menu-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        className="design-position-more-menu-icon-primary"
        d="M9 12.25c0 .414.336.75.75.75h5.5a.75.75 0 0 0 .75-.75v-.5a.75.75 0 0 0-.75-.75h-5.5a.75.75 0 0 0-.75.75z"
      ></path>
      <path
        className="design-position-more-menu-icon-tertiary"
        d="M19 6.5a.5.5 0 0 0-.5-.5h-12a.5.5 0 0 0 0 1h12a.5.5 0 0 0 .5-.5m0 11a.5.5 0 0 0-.5-.5h-12a.5.5 0 0 0 0 1h12a.5.5 0 0 0 .5-.5"
      ></path>
    </svg>
  ),
  moreHorizontal: (
    <svg className="design-position-more-menu-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        className="design-position-more-menu-icon-primary"
        d="M12.25 15a.75.75 0 0 0 .75-.75v-5.5a.75.75 0 0 0-.75-.75h-.5a.75.75 0 0 0-.75.75v5.5c0 .414.336.75.75.75z"
      ></path>
      <path
        className="design-position-more-menu-icon-tertiary"
        d="M6.5 5a.5.5 0 0 0-.5.5v12a.5.5 0 0 0 1 0v-12a.5.5 0 0 0-.5-.5m11 0a.5.5 0 0 0-.5.5v12a.5.5 0 0 0 1 0v-12a.5.5 0 0 0-.5-.5"
      ></path>
    </svg>
  ),
  checkSmall: (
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
  ),
} as const;
export type InspectorPositionIconName = keyof typeof icons;
export function InspectorPositionIcon({ name }: { name: InspectorPositionIconName }) {
  return icons[name];
}
