
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const dotenv = require("dotenv");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET;

if (!SECRET) {
  throw new Error("JWT_SECRET is missing from .env");
}

const DB_FILE = path.join(__dirname, "data.json");
const UPLOAD_DIR = path.join(__dirname, "uploads");

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function readDB() {
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}

function saveDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function initializeDB() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(
      DB_FILE,
      JSON.stringify({ users: [], reports: [] }, null, 2)
    );
  }

  const db = readDB();

  const accounts = [
    {
      name: "Municipal Administrator",
      email: "admin@streetcare.com",
      password: "Admin@123",
      role: "admin"
    },
    {
      name: "Repair Worker",
      email: "worker@streetcare.com",
      password: "Worker@123",
      role: "worker"
    }
  ];

  accounts.forEach(account => {
    const exists = db.users.find(
      u => u.email === account.email
    );

    if (!exists) {
      db.users.push({
        id: crypto.randomUUID(),
        name: account.name,
        email: account.email,
        password: bcrypt.hashSync(account.password, 10),
        role: account.role
      });
    }
  });

  saveDB(db);
}

initializeDB();

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueName =
      Date.now() + "-" + crypto.randomUUID() +
      path.extname(file.originalname).toLowerCase();

    cb(null, uniqueName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = [
      "image/jpeg",
      "image/png",
      "image/webp"
    ];

    if (!allowed.includes(file.mimetype)) {
      return cb(new Error("Only JPG, PNG and WEBP images are allowed."));
    }

    cb(null, true);
  }
});

function authenticate(req, res, next) {
  const header = req.headers.authorization;

  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({
      message: "Please login first."
    });
  }

  try {
    req.user = jwt.verify(header.split(" ")[1], SECRET);
    next();
  } catch {
    return res.status(401).json({
      message: "Invalid or expired login. Please login again."
    });
  }
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        message: "You do not have permission."
      });
    }

    next();
  };
}

// REGISTER CITIZEN
app.post("/api/register", (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({
      message: "Please fill all fields."
    });
  }

  if (password.length < 8) {
    return res.status(400).json({
      message: "Password must have at least 8 characters."
    });
  }

  const db = readDB();
  const normalizedEmail = email.trim().toLowerCase();

  if (db.users.some(u => u.email === normalizedEmail)) {
    return res.status(409).json({
      message: "Email already registered."
    });
  }

  const user = {
    id: crypto.randomUUID(),
    name: name.trim(),
    email: normalizedEmail,
    password: bcrypt.hashSync(password, 10),
    role: "citizen"
  };

  db.users.push(user);
  saveDB(db);

  res.status(201).json({
    message: "Registration successful. Please login."
  });
});

// LOGIN
app.post("/api/login", (req, res) => {
  const { email, password } = req.body;

  const db = readDB();

  const user = db.users.find(
    u => u.email === String(email || "").trim().toLowerCase()
  );

  if (!user || !bcrypt.compareSync(password || "", user.password)) {
    return res.status(401).json({
      message: "Incorrect email or password."
    });
  }

  const token = jwt.sign(
    {
      id: user.id,
      name: user.name,
      role: user.role
    },
    SECRET,
    { expiresIn: "8h" }
  );

  res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    }
  });
});

// CREATE STREETLIGHT REPORT
app.post(
  "/api/reports",
  authenticate,
  allowRoles("citizen"),
  upload.single("photo"),
  (req, res) => {
   const {
  description,
  address,
  latitude,
  longitude,
  faultType,
  landmark,
  phone
} = req.body;

    if (!req.file) {
      return res.status(400).json({
        message: "Please upload a streetlight photograph."
      });
    }

   if (!description || !address || !landmark || !phone) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({
        message: "Please provide description, address, landmark and phone number."
      });
    }
const cleanPhone = String(phone).trim();

if (!/^\+?[0-9\s()-]{10,18}$/.test(cleanPhone)) {
  fs.unlinkSync(req.file.path);
  return res.status(400).json({
    message: "Please enter a valid phone number."
  });
}
    const lat = Number(latitude);
    const lng = Number(longitude);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 || lat > 90 ||
      lng < -180 || lng > 180
    ) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({
        message: "Please provide valid GPS coordinates."
      });
    }

    const db = readDB();

    const report = {
      id: crypto.randomUUID(),
      complaintId:
        "SC-" + new Date().getFullYear() + "-" +
        crypto.randomBytes(3).toString("hex").toUpperCase(),
      userId: req.user.id,
      citizenName: req.user.name,
  description,
address,
landmark,
phone: cleanPhone,
faultType: faultType || "Other",
latitude: lat,
longitude: lng,
      photo: "/uploads/" + req.file.filename,
      status: "Reported",
      assignedWorker: null,
      createdAt: new Date().toISOString()
    };

    db.reports.unshift(report);
    saveDB(db);

    res.status(201).json({
      message: "Streetlight report submitted successfully.",
      report
    });
  }
);

// GET REPORTS
app.get("/api/reports", authenticate, (req, res) => {
  const db = readDB();

  let reports = db.reports;

  if (req.user.role === "citizen") {
    reports = reports.filter(
      r => r.userId === req.user.id
    );
  } else if (req.user.role === "worker") {
    reports = reports.filter(
      r => r.assignedWorker === req.user.id
    );
  }

  res.json(reports);
});

// GET WORKERS (ADMIN ONLY)
app.get(
  "/api/workers",
  authenticate,
  allowRoles("admin"),
  (req, res) => {
    const db = readDB();

    res.json(
      db.users
        .filter(u => u.role === "worker")
        .map(u => ({
          id: u.id,
          name: u.name,
          email: u.email
        }))
    );
  }
);

// UPDATE STATUS AND ASSIGN WORKER
app.patch(
  "/api/reports/:id",
  authenticate,
  allowRoles("admin", "worker"),
  (req, res) => {
    const db = readDB();

    const report = db.reports.find(
      r => r.id === req.params.id
    );

    if (!report) {
      return res.status(404).json({
        message: "Report not found."
      });
    }

    if (req.user.role === "worker") {
      if (report.assignedWorker !== req.user.id) {
        return res.status(403).json({
          message: "This task is not assigned to you."
        });
      }

      if (
        !["In Progress", "Resolved"].includes(req.body.status)
      ) {
        return res.status(400).json({
          message: "Invalid worker status."
        });
      }

      report.status = req.body.status;
    } else {
      const { status, assignedWorker } = req.body;

      const allowedStatuses = [
        "Reported",
        "Dispatched",
        "In Progress",
        "Resolved"
      ];

      if (status && !allowedStatuses.includes(status)) {
        return res.status(400).json({
          message: "Invalid status."
        });
      }

      if (status) report.status = status;

     if (assignedWorker !== undefined) {
  if (assignedWorker === null || assignedWorker === "") {
    report.assignedWorker = null;
  } else {
    const worker = db.users.find(
      u => u.id === assignedWorker && u.role === "worker"
    );

    if (!worker) {
      return res.status(400).json({
        message: "Select a valid worker."
      });
    }

    report.assignedWorker = worker.id;

    if (report.status === "Reported") {
      report.status = "Dispatched";
    }
  }
}
    }

    report.updatedAt = new Date().toISOString();
    saveDB(db);

    res.json({
      message: "Report updated successfully.",
      report
    });
  }
);

// SERVE UPLOADED PHOTOS
app.use("/uploads", express.static(UPLOAD_DIR));

// ERROR HANDLER
app.use((err, req, res, next) => {
  console.error(err.message);

  res.status(400).json({
    message: err.message || "Something went wrong."
  });
});

// START SERVER
app.listen(PORT, () => {
  console.log("--------------------------------");
  console.log("StreetCare server is running!");
  console.log(`Open: http://localhost:${PORT}`);
  console.log("--------------------------------");
});
