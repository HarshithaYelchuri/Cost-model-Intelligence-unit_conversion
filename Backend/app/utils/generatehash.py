import hashlib

def generate_file_hash(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()