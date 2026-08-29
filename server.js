const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 5000;
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || 'sk_test_1aa110ff36685503eee42856bbed78925a5fb6cf';

// Enable CORS for your GitHub Pages website
app.use(cors({ origin: '*' }));

// Capture raw body for Paystack HMAC verification
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true }));

// --- IN-MEMORY DATABASE ---
let courses = [
  { id: "IDV-LIT-101", category: "Digital Literacy", title: "Foundations of Modern Digital Literacy & Productivity", duration: "4 Weeks", tuitionFeeNGN: 45000, rating: 4.9, enrolled: 420 },
  { id: "IDV-AI-201", category: "AI Courses", title: "Enterprise AI & Autonomous LLM Workflows", duration: "8 Weeks", tuitionFeeNGN: 180000, rating: 4.98, enrolled: 580 },
  { id: "IDV-DAT-301", category: "Data Analytics", title: "Data Analytics with PowerBI, SQL & Python", duration: "8 Weeks", tuitionFeeNGN: 150000, rating: 4.92, enrolled: 640 },
  { id: "IDV-DEV-401", category: "Coding & Development", title: "Full-Stack Web Engineering & Modern Frameworks", duration: "12 Weeks", tuitionFeeNGN: 220000, rating: 4.95, enrolled: 710 },
  { id: "IDV-IOT-501", category: "IT & Cloud Systems", title: "Smart IoT Telemetry & Embedded Hardware Engineering", duration: "10 Weeks", tuitionFeeNGN: 200000, rating: 4.94, enrolled: 380 }
];

let students = [
  {
    studentId: "IDV-STD-2026-084",
    fullName: "Fatima Muhammad Lawal",
    email: "fatima.lawal@gmail.com",
    phone: "+234 806 288 2839",
    enrolledTrack: "Enterprise AI & Autonomous LLM Workflows",
    cohort: "2026.2",
    admissionStatus: "Admitted",
    paymentStatus: "Fully Paid",
    capstoneStatus: "Approved"
  }
];

let certificates = [
  {
    certificateId: "IDV-CERT-2026-1049",
    studentId: "IDV-STD-2026-084",
    studentName: "Fatima Muhammad Lawal",
    courseTrack: "Enterprise AI & Autonomous LLM Workflows",
    cohort: "2026.2",
    grade: "Distinction",
    issuedDate: "28/08/2026",
    verificationHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
  }
];

// --- API ENDPOINTS ---

// 1. Health Check
app.get('/', (req, res) => {
  res.status(200).json({
    status: "Active",
    holding: "iClick Digital Ventures",
    subsidiary: "iClick Digital Academy",
    cac: "BN 9772940",
    timestamp: new Date().toISOString()
  });
});

// 2. Fetch Catalog
app.get('/api/v1/academy/courses', (req, res) => {
  res.status(200).json({ success: true, count: courses.length, data: courses });
});

// 3. Ingest Student Admission
app.post('/api/v1/academy/admissions/apply', (req, res) => {
  try {
    const { fullName, email, phone, stateOfResidence, enrolledTrack, cohort } = req.body;
    if (!fullName || !email) {
      return res.status(400).json({ success: false, message: "Full Name and Email are required." });
    }

    const studentId = `IDV-STD-2026-${String(students.length + 85).padStart(3, '0')}`;
    const newStudent = {
      studentId,
      fullName,
      email,
      phone,
      stateOfResidence: stateOfResidence || "Sokoto / Abuja",
      enrolledTrack,
      cohort: cohort || "2026.2",
      admissionStatus: "Pending",
      paymentStatus: "Unpaid",
      capstoneStatus: "Not Started",
      appliedAt: new Date().toISOString()
    };

    students.push(newStudent);
    res.status(201).json({ success: true, message: "Admission application registered successfully.", data: newStudent });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4. Paystack Secure Payment Initialization
app.post('/api/v1/payments/initialize', async (req, res) => {
  try {
    const { studentId, courseId } = req.body;
    const student = students.find(s => s.studentId === studentId || s.email === studentId);
    const course = courses.find(c => c.id === courseId || c.title === courseId);

    if (!student || !course) {
      return res.status(404).json({ success: false, message: "Student or Course record not found." });
    }

    const amountInKobo = course.tuitionFeeNGN * 100;
    const reference = `IDV_PAY_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

    const paystackRes = await axios.post(
      'https://api.paystack.co/transaction/initialize',
      {
        email: student.email,
        amount: amountInKobo,
        reference: reference,
        callback_url: 'https://www.iclickdigitalventures.com/academy.html?payment=success',
        metadata: {
          studentId: student.studentId,
          studentName: student.fullName,
          courseId: course.id,
          courseTitle: course.title
        }
      },
      {
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json'
        }
      }
    );

    res.status(200).json({
      success: true,
      authorization_url: paystackRes.data.data.authorization_url,
      reference: reference
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.response?.data?.message || err.message });
  }
});

// 5. Paystack Webhook Listener (HMAC SHA-512 Verification)
app.post('/api/v1/payments/webhook', (req, res) => {
  try {
    const hash = crypto
      .createHmac('sha512', PAYSTACK_SECRET_KEY)
      .update(req.rawBody || JSON.stringify(req.body))
      .digest('hex');

    if (hash !== req.headers['x-paystack-signature']) {
      return res.status(401).send('Untrusted signature.');
    }

    res.sendStatus(200);

    const event = req.body;
    if (event.event === 'charge.success') {
      const { metadata, amount, reference } = event.data;
      const studentId = metadata?.studentId;

      const student = students.find(s => s.studentId === studentId);
      if (student) {
        student.paymentStatus = 'Fully Paid';
        student.admissionStatus = 'Admitted';
        console.log(`[Payment Verified] ₦${amount / 100} confirmed for ${student.fullName} (${studentId})`);
      }
    }
  } catch (err) {
    console.error('Webhook Error:', err);
  }
});

// 6. Public Certificate Verification
app.get('/api/v1/academy/verify/:query', (req, res) => {
  const q = req.params.query.toLowerCase();
  const cert = certificates.find(c => c.certificateId.toLowerCase() === q || c.verificationHash.toLowerCase() === q);

  if (!cert) {
    return res.status(404).json({ success: false, verified: false, message: "Certificate not found." });
  }

  res.status(200).json({
    success: true,
    verified: true,
    data: {
      ...cert,
      issuingAuthority: "iClick Digital Academy (CAC BN: 9772940)"
    }
  });
});

app.listen(PORT, () => {
  console.log(`[iClick Academy Server] Running on Port ${PORT}`);
});
