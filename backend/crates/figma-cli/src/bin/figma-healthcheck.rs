use std::{
    env,
    io::{Read, Write},
    net::{SocketAddr, TcpStream},
    process::ExitCode,
    time::Duration,
};

const IO_TIMEOUT: Duration = Duration::from_secs(2);

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("healthcheck failed: {message}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<(), String> {
    let mut arguments = env::args().skip(1);
    let address = arguments
        .next()
        .ok_or_else(|| "usage: figma-healthcheck <ip:port> <path>".to_owned())?;
    let request_path = arguments
        .next()
        .ok_or_else(|| "usage: figma-healthcheck <ip:port> <path>".to_owned())?;

    if arguments.next().is_some() || !request_path.starts_with('/') {
        return Err("usage: figma-healthcheck <ip:port> <path>".to_owned());
    }

    let socket_address: SocketAddr = address
        .parse()
        .map_err(|error| format!("invalid socket address {address:?}: {error}"))?;
    let mut stream = TcpStream::connect_timeout(&socket_address, IO_TIMEOUT)
        .map_err(|error| format!("cannot connect to {socket_address}: {error}"))?;
    stream
        .set_read_timeout(Some(IO_TIMEOUT))
        .map_err(|error| format!("cannot set read timeout: {error}"))?;
    stream
        .set_write_timeout(Some(IO_TIMEOUT))
        .map_err(|error| format!("cannot set write timeout: {error}"))?;

    let request =
        format!("GET {request_path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
    stream
        .write_all(request.as_bytes())
        .map_err(|error| format!("cannot write request: {error}"))?;

    let mut response_prefix = [0_u8; 256];
    let bytes_read = stream
        .read(&mut response_prefix)
        .map_err(|error| format!("cannot read response: {error}"))?;
    let response = std::str::from_utf8(&response_prefix[..bytes_read])
        .map_err(|error| format!("response was not valid HTTP text: {error}"))?;
    let status_code = response
        .lines()
        .next()
        .and_then(|status_line| status_line.split_whitespace().nth(1))
        .and_then(|value| value.parse::<u16>().ok())
        .ok_or_else(|| "response did not contain a valid HTTP status".to_owned())?;

    if (200..300).contains(&status_code) {
        Ok(())
    } else {
        Err(format!("endpoint returned HTTP {status_code}"))
    }
}
