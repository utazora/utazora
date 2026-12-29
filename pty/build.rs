/// Windows shows these under Properties, and signing needs the name and the version of the app on every program in it.
fn main() {
    #[cfg(windows)]
    winresource::WindowsResource::new()
        .set("ProductName", "Utazora")
        .set("FileDescription", "Utazora terminal")
        .set("CompanyName", "Utazora")
        .set("OriginalFilename", "agent-hub-pty.exe")
        .compile()
        .expect("the version of the terminal program could not be added");
}
